import {
  FilterablePaymentCollectionProps,
  IPaymentModuleService,
  PaymentCollectionUpdatableFields,
} from "@medusajs/framework/types"
import {
  Modules,
  PaymentCollectionStatus,
  getSelectsAndRelationsFromObjectArray,
  isPresent,
  removeUndefined,
} from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

/**
 * The data to update a payment collection.
 */
export interface UpdatePaymentCollectionStepInput {
  /**
   * The filters to select the payment collections to update.
   */
  selector: FilterablePaymentCollectionProps
  /**
   * The data to update in the selected payment collections.
   */
  update: PaymentCollectionUpdatableFields
}

export const updatePaymentCollectionStepId = "update-payment-collection"
/**
 * This step updates payment collections matching the specified filters.
 * 
 * @example
 * const data = updatePaymentCollectionStep({
 *   selector: {
 *     id: "paycol_123",
 *   },
 *   update: {
 *     amount: 10,
 *   }
 * })
 */
export const updatePaymentCollectionStep = createStep(
  updatePaymentCollectionStepId,
  async (data: UpdatePaymentCollectionStepInput, { container }) => {
    if (!isPresent(data) || !isPresent(data.selector)) {
      return new StepResponse([], [])
    }

    const paymentModuleService = container.resolve<IPaymentModuleService>(
      Modules.PAYMENT
    )

    const { selects, relations } = getSelectsAndRelationsFromObjectArray(
      [data.update],
      // Pagly: an amount is an object too: it wasn't read, so not put back.
      { objectFields: ["amount", "metadata"] }
    )

    const prevData = await paymentModuleService.listPaymentCollections(
      data.selector,
      {
        select: selects,
        relations,
      }
    )

    const updated = await paymentModuleService.updatePaymentCollections(
      data.selector,
      data.update
    )

    return new StepResponse(updated, prevData)
  },
  async (prevData, { container }) => {
    if (!prevData?.length) {
      return
    }
    const paymentModuleService = container.resolve<IPaymentModuleService>(
      Modules.PAYMENT
    )

    // Pagly: a payment that was let go meanwhile isn't held again by undoing
    // this: its collection keeps the status it has.
    const held = prevData.filter(({ status }) =>
      [
        PaymentCollectionStatus.AUTHORIZED,
        PaymentCollectionStatus.PARTIALLY_AUTHORIZED,
      ].includes(status as PaymentCollectionStatus)
    )
    const now = held.length
      ? await paymentModuleService.listPaymentCollections(
          { id: held.map(({ id }) => id) },
          { select: ["id"], relations: ["payments"], take: held.length }
        )
      : []
    const letGo = now
      .filter(
        ({ payments }) =>
          !!payments?.length && payments.every((p) => !!p.canceled_at)
      )
      .map(({ id }) => id)

    await paymentModuleService.upsertPaymentCollections(
      prevData.map((pc) =>
        // Pagly: only what was read: a currency left undefined was refused.
        removeUndefined({
          id: pc.id,
          amount: pc.amount,
          currency_code: pc.currency_code,
          status: letGo.includes(pc.id) ? undefined : pc.status,
          metadata: pc.metadata,
        })
      )
    )
  }
)
