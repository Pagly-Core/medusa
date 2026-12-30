import { isDefined, Modules } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import type {
  BigNumberInput,
  IOrderModuleService,
} from "@medusajs/framework/types"

export const restoreDraftOrderShippingMethodsStepId =
  "restore-draft-order-shipping-methods"

/**
 * The details of the shipping methods to restore.
 */
export interface RestoreDraftOrderShippingMethodsStepInput {
  /**
   * The shipping methods to restore.
   */
  shippingMethods: {
    /**
     * The ID of the shipping method.
     */
    id: string
    /**
     * The shipping method's details before the edit.
     */
    before: {
      /**
       * The ID of the shipping option.
       */
      shipping_option_id: string
      /**
       * The amount of the shipping method.
       */
      amount: BigNumberInput
      /**
       * Pagly: whether the amount is one of the merchant's own. Left as it is
       * when it isn't given.
       */
      is_custom_amount?: boolean
      /**
       * Pagly: whether the amount has the taxes in it. Left as it is when it
       * isn't given.
       */
      is_tax_inclusive?: boolean
    }
    /**
     * The shipping method's details after the edit.
     */
    after: {
      /**
       * The ID of the shipping option.
       */
      shipping_option_id: string
      /**
       * The amount of the shipping method.
       */
      amount: BigNumberInput
      /**
       * Pagly: whether the amount is one of the merchant's own. Left as it is
       * when it isn't given.
       */
      is_custom_amount?: boolean
      /**
       * Pagly: whether the amount has the taxes in it. Left as it is when it
       * isn't given.
       */
      is_tax_inclusive?: boolean
    }
  }[]
}

// Pagly: an edit begun before the last two were kept has none, and the order module refuses an undefined value.
const toUpdate = (
  id: string,
  {
    shipping_option_id,
    amount,
    is_custom_amount,
    is_tax_inclusive,
  }: RestoreDraftOrderShippingMethodsStepInput["shippingMethods"][0]["before"]
) => ({
  id,
  shipping_option_id,
  amount,
  ...(isDefined(is_custom_amount) ? { is_custom_amount } : {}),
  ...(isDefined(is_tax_inclusive) ? { is_tax_inclusive } : {}),
})

/**
 * This step restores the shipping methods of a draft order.
 * It's useful when you need to revert changes made by a canceled draft order edit.
 *
 * @example
 * const data = restoreDraftOrderShippingMethodsStep({
 *   shippingMethods: [
 *     {
 *       id: "shipping_method_123",
 *       before: {
 *         shipping_option_id: "shipping_option_123",
 *         amount: 10
 *       },
 *       after: {
 *         shipping_option_id: "shipping_option_123",
 *         amount: 10
 *       }
 *     },
 *   ],
 * })
 */
export const restoreDraftOrderShippingMethodsStep = createStep(
  restoreDraftOrderShippingMethodsStepId,
  async function (
    input: RestoreDraftOrderShippingMethodsStepInput,
    { container }
  ) {
    const service = container.resolve<IOrderModuleService>(Modules.ORDER)

    await service.updateOrderShippingMethods(
      input.shippingMethods.map(({ id, before }) => toUpdate(id, before))
    )

    return new StepResponse(void 0, input.shippingMethods)
  },
  async (input, { container }) => {
    const service = container.resolve<IOrderModuleService>(Modules.ORDER)

    if (!input) {
      return
    }

    await service.updateOrderShippingMethods(
      input.map(({ id, after }) => toUpdate(id, after))
    )
  }
)
