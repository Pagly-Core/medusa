import {
  ChangeActionType,
  isDefined,
  MedusaError,
  OrderChangeStatus,
} from "@medusajs/framework/utils"
import {
  createWorkflow,
  transform,
  when,
  WorkflowData,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  BigNumberInput,
  OrderChangeDTO,
  OrderDTO,
  ShippingOptionDTO,
} from "@medusajs/framework/types"
import { useQueryGraphStep, useRemoteQueryStep } from "../../common"
import { getTranslatedShippingOptionsStep } from "../../common/steps/get-translated-shipping-option"
import {
  createOrderChangeActionsWorkflow,
  previewOrderChangeStep,
  updateOrderTaxLinesWorkflow,
} from "../../order"
import {
  updateDraftOrderShippingMethodStep,
  UpdateDraftOrderShippingMethodStepInput,
} from "../steps/update-draft-order-shipping-metod"
import { validateDraftOrderChangeStep } from "../steps/validate-draft-order-change"
import { draftOrderFieldsForRefreshSteps } from "../utils/fields"
import { getShippingToRestore } from "../utils/shipping-to-restore"
import { acquireLockStep, releaseLockStep } from "../../locking"
import { computeDraftOrderAdjustmentsWorkflow } from "./compute-draft-order-adjustments"
import { fetchShippingOptionForDraftOrderWorkflow } from "./fetch-draft-order-shipping-option"

export const updateDraftOrderShippingMethodWorkflowId =
  "update-draft-order-shipping-method"

/**
 * The details of the shipping method to update in the order edit.
 */
export interface UpdateDraftOrderShippingMethodWorkflowInput {
  /**
   * The ID of the order to update the shipping method in its edit.
   */
  order_id: string
  data: {
    /**
     * The ID of the shipping method to update.
     */
    shipping_method_id: string
    /**
     * The ID of the shipping method's option. Given without a custom amount,
     * the shipping method takes the option's price. It takes the name of
     * another option than the one it has.
     */
    shipping_option_id?: string
    /**
     * Set a custom amount for the shipping method.
     */
    custom_amount?: BigNumberInput
    /**
     * A note viewed by admins only related to the shipping method.
     */
    internal_note?: string | null
  }
}

/**
 * This workflow updates an existing shipping method in a draft order edit. It's used by the
 * [Update Shipping Method in Draft Order Edit Admin API Route](https://docs.medusajs.com/api/admin/draft-orders/update-shipping-method).
 *
 * You can use this workflow within your customizations or your own custom workflows, allowing you to wrap custom logic around
 * updating an existing shipping method in a draft order edit.
 *
 * @example
 * const { result } = await updateDraftOrderShippingMethodWorkflow(container)
 * .run({
 *   input: {
 *     order_id: "order_123",
 *     data: {
 *       shipping_method_id: "sm_123",
 *       custom_amount: 10,
 *     }
 *   }
 * })
 *
 * @summary
 *
 * Update an existing shipping method in a draft order edit.
 */
export const updateDraftOrderShippingMethodWorkflow = createWorkflow(
  updateDraftOrderShippingMethodWorkflowId,
  function (input: WorkflowData<UpdateDraftOrderShippingMethodWorkflowInput>) {
    acquireLockStep({
      key: input.order_id,
      timeout: 2,
      ttl: 10,
    })

    const order: OrderDTO = useRemoteQueryStep({
      entry_point: "orders",
      fields: ["id", "status", "is_draft_order", "currency_code", "locale"],
      variables: { id: input.order_id },
      list: false,
      throw_if_key_not_found: true,
    }).config({ name: "order-query" })

    const orderChange: OrderChangeDTO = useRemoteQueryStep({
      entry_point: "order_change",
      fields: ["id", "status", "version", "actions.*"],
      variables: {
        filters: {
          order_id: input.order_id,
          status: [OrderChangeStatus.PENDING, OrderChangeStatus.REQUESTED],
        },
      },
      list: false,
    }).config({ name: "order-change-query" })

    validateDraftOrderChangeStep({ order, orderChange })

    // Pagly: a way to ship given without a price takes its option's, as when it is added.
    const optionPrice = when(
      "get-shipping-option-price",
      { input },
      ({ input }) =>
        !!input.data.shipping_option_id && !isDefined(input.data.custom_amount)
    ).then(() => {
      const shippingOption = fetchShippingOptionForDraftOrderWorkflow.runAsStep(
        {
          input: {
            order_id: order.id,
            shipping_option_id: input.data.shipping_option_id!,
            currency_code: order.currency_code,
          },
        }
      )

      return transform(shippingOption, (option) => {
        const price = option?.calculated_price
        if ((price?.calculated_amount ?? null) === null) {
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            `Shipping option ${option?.id} has no price in the draft order's currency. Pass custom_amount.`
          )
        }
        return {
          amount: price.calculated_amount,
          is_custom_amount: false,
          is_tax_inclusive: !!price.is_calculated_price_tax_inclusive,
        }
      })
    })

    const shippingMethod = useRemoteQueryStep({
      entry_point: "order_shipping_method",
      fields: ["id", "shipping_option_id"],
      variables: { id: input.data.shipping_method_id },
      list: false,
    }).config({ name: "shipping-method-query" })

    // Pagly: the same way to ship keeps its name and data, also when its option was deleted.
    const isAnother = transform(
      { input, shippingMethod },
      ({ input, shippingMethod }) =>
        !!shippingMethod &&
        !!input.data.shipping_option_id &&
        input.data.shipping_option_id !== shippingMethod.shipping_option_id
    )

    // The one it had before the edit, chosen again, has what it had then. A change saved before names were kept
    // renamed nothing, so it has them still.
    const own = transform(
      { input, orderChange, isAnother },
      ({ input: { data }, orderChange, isAnother }) => {
        const [method] = isAnother
          ? getShippingToRestore(orderChange.actions, [data.shipping_method_id])
          : []
        const before = method?.before
        if (before?.shipping_option_id !== data.shipping_option_id) {
          return
        }
        return isDefined(before?.name)
          ? { name: before.name, data: before.data ?? null }
          : {}
      }
    )

    // Any other has its option's name, as when it is added, and no data: that of the one before isn't its own.
    const optionName = when(
      "get-new-shipping-option-name",
      { isAnother, own },
      ({ isAnother, own }) => isAnother && !own
    ).then(() => {
      const { data: shippingOption } = useQueryGraphStep({
        entity: "shipping_option",
        fields: ["id", "name"],
        filters: { id: input.data.shipping_option_id! },
        options: { isList: false, throwIfKeyNotFound: true },
      }).config({ name: "new-shipping-option-query" })

      const translatedOptions = getTranslatedShippingOptionsStep({
        shippingOptions: transform(shippingOption, (option) => [
          option as ShippingOptionDTO,
        ]),
        locale: order.locale!,
      })

      return transform(translatedOptions, ([option]) => ({
        name: option.name,
        data: null,
      }))
    })
    const renamed = transform(
      { own, optionName },
      ({
        own,
        optionName,
      }): Pick<UpdateDraftOrderShippingMethodStepInput, "name" | "data"> =>
        own ?? optionName ?? {}
    )

    const { before, after } = updateDraftOrderShippingMethodStep(
      transform(
        { input, optionPrice, renamed },
        ({ input: { order_id, data }, optionPrice, renamed }) => ({
          order_id,
          shipping_method_id: data.shipping_method_id,
          shipping_option_id: data.shipping_option_id,
          ...(isDefined(data.custom_amount)
            ? { amount: data.custom_amount }
            : optionPrice),
          ...renamed,
        })
      )
    )

    updateOrderTaxLinesWorkflow.runAsStep({
      input: {
        order_id: order.id,
        shipping_method_ids: [input.data.shipping_method_id],
      },
    })

    const orderChangeActionInput = transform(
      { order, orderChange, data: input.data, before, after, renamed },
      ({ order, orderChange, data, before, after, renamed }) => {
        return {
          order_change_id: orderChange.id,
          reference: "order_shipping_method",
          reference_id: data.shipping_method_id,
          order_id: order.id,
          version: orderChange.version,
          action: ChangeActionType.SHIPPING_UPDATE,
          internal_note: data.internal_note,
          details: {
            old_shipping_option_id: before.shipping_option_id,
            new_shipping_option_id: after.shipping_option_id,
            old_amount: before.amount,
            new_amount: after.amount,
            // Pagly: for canceling the edit to put them back.
            old_is_custom_amount: before.is_custom_amount,
            new_is_custom_amount: after.is_custom_amount,
            old_is_tax_inclusive: before.is_tax_inclusive,
            new_is_tax_inclusive: after.is_tax_inclusive,
            ...(isDefined(renamed.name) && {
              old_name: before.name,
              new_name: renamed.name,
              old_data: before.data ?? null,
              new_data: renamed.data,
            }),
          },
        }
      }
    )

    createOrderChangeActionsWorkflow.runAsStep({
      input: [orderChangeActionInput as any],
    })

    const refetchedOrder = useRemoteQueryStep({
      entry_point: "orders",
      fields: draftOrderFieldsForRefreshSteps,
      variables: { id: input.order_id },
      list: false,
      throw_if_key_not_found: true,
    }).config({ name: "refetched-order-query" })

    const appliedPromoCodes = transform(
      refetchedOrder,
      (refetchedOrder) =>
        refetchedOrder.promotions?.map((promotion) => promotion?.code) ?? []
    )

    when(
      appliedPromoCodes,
      (appliedPromoCodes) => appliedPromoCodes.length > 0
    ).then(() => {
      computeDraftOrderAdjustmentsWorkflow.runAsStep({
        input: {
          order_id: input.order_id,
        },
      })
    })

    releaseLockStep({
      key: input.order_id,
    })

    return new WorkflowResponse(previewOrderChangeStep(input.order_id))
  }
)
