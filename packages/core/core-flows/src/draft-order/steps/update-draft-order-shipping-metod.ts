import {
  isDefined,
  MathBN,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import type {
  BigNumberInput,
  IOrderModuleService,
} from "@medusajs/framework/types"

export const updateDraftOrderShippingMethodStepId =
  "update-draft-order-shipping-method"

/**
 * The details of the shipping method to update in a draft order.
 */
export interface UpdateDraftOrderShippingMethodStepInput {
  /**
   * The ID of the draft order.
   */
  order_id: string
  /**
   * The ID of the shipping method to update.
   */
  shipping_method_id: string
  /**
   * The ID of the shipping method's option.
   */
  shipping_option_id?: string
  /**
   * The amount of the shipping method.
   */
  amount?: BigNumberInput
  /**
   * Pagly: whether the amount is one of the merchant's own, and not its
   * shipping option's. When it isn't given, another amount than the one the
   * shipping method has is the merchant's own.
   */
  is_custom_amount?: boolean
  /**
   * Pagly: whether the amount has the taxes in it.
   */
  is_tax_inclusive?: boolean
  /**
   * Pagly: the name of the shipping method, given when it changes to another
   * option.
   */
  name?: string
  /**
   * Pagly: the data of the shipping method, given when it changes to another
   * option. An object is merged into the data it has, and `null` empties it.
   */
  data?: Record<string, unknown> | null
  /**
   * The metadata of the shipping method.
   */
  metadata?: Record<string, unknown> | null
}

/**
 * This step updates the shipping method of a draft order.
 *
 * @example
 * const data = updateDraftOrderShippingMethodStep({
 *   order_id: "order_123",
 *   shipping_method_id: "sm_123",
 *   amount: 10,
 * })
 */
export const updateDraftOrderShippingMethodStep = createStep(
  updateDraftOrderShippingMethodStepId,
  async function (
    input: UpdateDraftOrderShippingMethodStepInput,
    { container }
  ) {
    const service = container.resolve<IOrderModuleService>(Modules.ORDER)

    const [beforeUpdate] = await service.listOrderShippingMethods(
      {
        id: input.shipping_method_id,
      },
      {
        take: 1,
        select: [
          "id",
          "shipping_option_id",
          "amount",
          "is_custom_amount",
          "is_tax_inclusive",
          "name",
          "data",
        ],
      }
    )

    if (!beforeUpdate) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `A shipping method with id ${input.shipping_method_id} was not found`
      )
    }

    // Pagly: what isn't given stays as it is. Passed as undefined, the amount was refused.
    const after = {
      shipping_option_id:
        input.shipping_option_id ?? beforeUpdate.shipping_option_id,
      amount: input.amount ?? beforeUpdate.amount,
      // The dialog sends the amount it shows also when nobody changed it: that one isn't the merchant's own.
      is_custom_amount:
        input.is_custom_amount ??
        (beforeUpdate.is_custom_amount ||
          (isDefined(input.amount) &&
            !MathBN.eq(input.amount, beforeUpdate.amount))),
      is_tax_inclusive: input.is_tax_inclusive ?? beforeUpdate.is_tax_inclusive,
      name: input.name ?? beforeUpdate.name,
      data: (isDefined(input.data) ? input.data : beforeUpdate.data) as
        | Record<string, unknown>
        | undefined,
    }

    const [updatedMethod] = await service.updateOrderShippingMethods([
      { id: input.shipping_method_id, ...after },
    ])

    return new StepResponse(
      {
        before: beforeUpdate,
        after: updatedMethod,
      },
      beforeUpdate
    )
  },
  async (input, { container }) => {
    const service = container.resolve<IOrderModuleService>(Modules.ORDER)

    if (!input) {
      return
    }

    await service.updateOrderShippingMethods([input])
  }
)
