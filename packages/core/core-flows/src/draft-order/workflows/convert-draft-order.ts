import {
  ChangeActionType,
  EventPriority,
  MathBN,
  Modules,
  OrderChangeStatus,
  OrderChangeType,
  OrderStatus,
  OrderWorkflowEvents,
  PaymentCollectionStatus,
  ReservationItemWorkflowEvents,
} from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  parallelize,
  StepResponse,
  transform,
  when,
  WorkflowData,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import type {
  ConfirmVariantInventoryWorkflowInputDTO,
  IOrderModuleService,
  OrderDTO,
} from "@medusajs/framework/types"
import { emitEventStep, useRemoteQueryStep } from "../../common"
import {
  createOrUpdateOrderPaymentCollectionWorkflow,
  deleteOrderChangesStep,
  updateOrderTaxLinesWorkflow,
} from "../../order"
import {
  recordDraftOrderUsageStep,
  registerDraftOrderUsageStep,
} from "../steps/register-draft-order-usage"
import { validateDraftOrderStep } from "../steps/validate-draft-order"
import { acquireLockStep, releaseLockStep } from "../../locking"
import {
  prepareConfirmInventoryInput,
  requiredOrderFieldsForInventoryConfirmation,
} from "../../cart/utils/prepare-confirm-inventory-input"
import { reserveInventoryStep } from "../../cart"

export const convertDraftOrderWorkflowId = "convert-draft-order"

/**
 * The details of the draft order to convert to an order.
 */
export interface ConvertDraftOrderWorkflowInput {
  /**
   * The ID of the draft order to convert to an order.
   */
  id: string
}

/**
 * The details of the draft order to convert to an order.
 */
export interface ConvertDraftOrderStepInput {
  /**
   * The ID of the draft order to convert to an order.
   */
  id: string
}

/**
 * This step converts a draft order to a pending order.
 */
export const convertDraftOrderStep = createStep(
  "convert-draft-order",
  async function ({ id }: ConvertDraftOrderStepInput, { container }) {
    const service = container.resolve<IOrderModuleService>(Modules.ORDER)

    const response = await service.updateOrders([
      {
        id,
        status: OrderStatus.PENDING,
        is_draft_order: false,
      },
    ])

    const order = response[0]

    return new StepResponse(order, {
      id,
    })
  },
  async function (prevData, { container }) {
    if (!prevData) {
      return
    }

    const service = container.resolve<IOrderModuleService>(Modules.ORDER)

    await service.updateOrders([
      {
        id: prevData.id,
        status: OrderStatus.DRAFT,
        is_draft_order: true,
      },
    ])
  }
)

/**
 * This workflow converts a draft order to a pending order. It's used by the
 * [Convert Draft Order to Order Admin API Route](https://docs.medusajs.com/api/admin/draft-orders/convert-to-order).
 *
 * You can use this workflow within your customizations or your own custom workflows, allowing you to wrap custom logic around
 * converting a draft order to a pending order.
 *
 * @example
 * const { result } = await convertDraftOrderWorkflow(container)
 * .run({
 *   input: {
 *     id: "order_123",
 *   }
 * })
 *
 * @summary
 *
 * Convert a draft order to a pending order.
 */
export const convertDraftOrderWorkflow = createWorkflow(
  convertDraftOrderWorkflowId,
  function (
    input: WorkflowData<ConvertDraftOrderWorkflowInput>
  ): WorkflowResponse<OrderDTO> {
    acquireLockStep({
      key: input.id,
      timeout: 2,
      // Pagly: as long as a cart's, or a second one could count its promotions again.
      ttl: 120,
    })

    const order = useRemoteQueryStep({
      entry_point: "orders",
      fields: [
        "id",
        "status",
        "is_draft_order",
        "payment_collections.status",
        "payment_collections.captured_amount",
        "payment_collections.refunded_amount",
        // Pagly: for the use of its promotions.
        "email",
        "customer_id",
        "items.adjustments.*",
        "shipping_methods.adjustments.*",
      ],
      variables: {
        id: input.id,
      },
      list: false,
      throw_if_key_not_found: true,
    }).config({ name: "order-query" })

    validateDraftOrderStep({ order })

    // Pagly: the promotions count here, as a cart's do when it becomes an order.
    // First of all, so that one with no uses left leaves the draft as it was. The
    // discount stays the one agreed: it isn't worked out again. Only a draft whose
    // money the store has is never refused; one paid and refunded can be.
    const isPaid = transform(
      { order },
      ({ order }) =>
        !!order.payment_collections?.some(
          ({ status, captured_amount, refunded_amount }) =>
            status === PaymentCollectionStatus.AUTHORIZED ||
            status === PaymentCollectionStatus.PARTIALLY_AUTHORIZED ||
            MathBN.gt(captured_amount ?? 0, refunded_amount ?? 0)
        )
    )
    const usage = registerDraftOrderUsageStep({ order, is_paid: isPaid })
    recordDraftOrderUsageStep({
      order_id: input.id,
      uses: usage.uses,
      context: usage.context,
    })

    // Safety net: recompute the order's tax lines before placing the order so it
    // can never carry stale tax lines (e.g. from an address change that didn't
    // re-tax). The recompute respects the region's `automatic_taxes` setting.
    updateOrderTaxLinesWorkflow.runAsStep({
      input: {
        order_id: input.id,
      },
    })

    // Pagly: only an edit gave a draft its payment collection, so one converted
    // without an edit couldn't be marked as paid. A payment already authorized
    // on the draft is left as it is, also when part of it was captured: updating
    // it would cancel it. A partially captured collection holds nothing: it gets
    // that status when the rest of it is canceled.
    when("draft-has-no-held-payment", { order }, ({ order }) => {
      return !order.payment_collections?.some(({ status }) =>
        [
          PaymentCollectionStatus.AUTHORIZED,
          PaymentCollectionStatus.PARTIALLY_AUTHORIZED,
        ].includes(status)
      )
    }).then(() => {
      createOrUpdateOrderPaymentCollectionWorkflow.runAsStep({
        input: {
          order_id: input.id,
        },
      })
    })

    const orderItems = useRemoteQueryStep({
      entry_point: "order",
      fields: requiredOrderFieldsForInventoryConfirmation,
      variables: { id: input.id },
      list: false,
      throw_if_key_not_found: true,
    }).config({ name: "order-items-query" })

    const orderChanges = useRemoteQueryStep({
      entry_point: "order_change",
      fields: [
        "id",
        "status",
        "change_type",
        "actions.action",
        "actions.details",
      ],
      variables: { filters: { order_id: input.id } },
    }).config({ name: "order-changes-query" })

    // Pagly: an edit left open with no changes would only get in the way of the
    // order's next steps. One with changes stays, to be confirmed or canceled.
    const emptyEditIds = transform({ orderChanges }, ({ orderChanges }) =>
      (orderChanges ?? [])
        .filter(
          ({ status, change_type, actions }) =>
            change_type === OrderChangeType.EDIT &&
            [OrderChangeStatus.PENDING, OrderChangeStatus.REQUESTED].includes(
              status
            ) &&
            !actions?.length
        )
        .map(({ id }) => id)
    )

    when("draft-has-empty-edits", { emptyEditIds }, ({ emptyEditIds }) => {
      return emptyEditIds.length > 0
    }).then(() => {
      deleteOrderChangesStep({ ids: emptyEditIds })
    })

    const { variants, items } = transform(
      { orderItems, orderChanges },
      ({ orderItems, orderChanges }) => {
        const items: ConfirmVariantInventoryWorkflowInputDTO["items"] = []
        const variants: ConfirmVariantInventoryWorkflowInputDTO["variants"] =
          []

        const backorderItemIds = new Set(
          (orderChanges ?? [])
            .flatMap((change) => change.actions ?? [])
            .filter(
              (a) =>
                a.action === ChangeActionType.ITEM_ADD &&
                a.details?.allow_backorder
            )
            .map((a) => a.details?.reference_id)
        )

        for (const orderItem of orderItems.items ?? []) {
          items.push({
            variant_id: orderItem.variant?.id,
            quantity: orderItem.quantity,
            id: orderItem.id,
            allow_backorder: backorderItemIds.has(orderItem.id),
          })
          if (orderItem.variant) {
            variants.push(orderItem.variant)
          }
        }

        return {
          variants,
          items,
        }
      }
    )

    const formatedInventoryItems = transform(
      {
        input: {
          sales_channel_id: (orderItems as any).sales_channel_id,
          variants,
          items,
        },
      },
      prepareConfirmInventoryInput
    )

    const createdReservations = reserveInventoryStep(formatedInventoryItems)

    const reservationCreatedEvents = transform(
      { createdReservations, order },
      ({ createdReservations, order }) => {
        return (createdReservations ?? []).map((reservation) => ({
          id: reservation.id,
          order_id: order.id,
        }))
      }
    )

    emitEventStep({
      eventName: ReservationItemWorkflowEvents.CREATED,
      data: reservationCreatedEvents,
    }).config({ name: "emit-reservation-item-created" })

    const updatedOrder = convertDraftOrderStep({ id: input.id })

    parallelize(
      releaseLockStep({
        key: input.id,
      }),
      emitEventStep({
        eventName: OrderWorkflowEvents.PLACED,
        data: { id: updatedOrder.id },
        options: {
          priority: EventPriority.CRITICAL,
        },
      })
    )

    return new WorkflowResponse(updatedOrder)
  }
)
