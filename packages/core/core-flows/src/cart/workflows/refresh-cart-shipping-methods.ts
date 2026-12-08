import {
  isDefined,
  isPresent,
  MathBN,
  Modules,
} from "@medusajs/framework/utils"
import {
  createHook,
  createStep,
  createWorkflow,
  parallelize,
  StepResponse,
  transform,
  when,
  WorkflowData,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { AdditionalData, ICartModuleService } from "@medusajs/types"
import { useQueryGraphStep } from "../../common"
import { acquireLockStep, releaseLockStep } from "../../locking"
import { removeShippingMethodFromCartStep, validateCartStep } from "../steps"
import { updateShippingMethodsStep } from "../steps/update-shipping-methods"
import { listShippingOptionsForCartWithPricingWorkflow } from "./list-shipping-options-for-cart-with-pricing"

/**
 * The details of the cart to refresh.
 */
export type RefreshCartShippingMethodsWorkflowInput = {
  /**
   * The cart's ID.
   */
  cart_id?: string
  /**
   * The Cart reference. It is used as given when it carries `items` (with
   * `requires_shipping` and `variant.product.shipping_profile.id`) and its
   * `shipping_methods` (with `shipping_option_id` and `data`); otherwise the
   * cart is read again.
   */
  cart?: any
  /**
   * Pagly: read the cart's shipping methods again, alone, and judge them as
   * stored: the caller wrote to the cart after it read it, and another
   * request may have changed the methods meanwhile. The handed-in items are
   * used as they are.
   */
  refetch_shipping_methods?: boolean
}

/**
 * Pagly: a cart's shipping methods as stored, with what the refresh judges
 * them by: one read of the methods alone.
 */
export const listCartShippingMethodsStepId = "list-cart-shipping-methods"
const listCartShippingMethodsStep = createStep(
  listCartShippingMethodsStepId,
  async (cartId: string, { container }) => {
    const cartModule = container.resolve<ICartModuleService>(Modules.CART)
    const methods = await cartModule.listShippingMethods(
      { cart_id: cartId },
      { select: ["id", "shipping_option_id", "data", "amount"] }
    )

    return new StepResponse(methods)
  }
)

/**
 * Pagly: the cart fields the shipping refresh reads: what it judges the cart's
 * shipping methods by, plus what its validate hook is given on every path (the
 * cart's total, currency, region, sales channel and address, as a handed-in
 * cart carries them). No relation is read whole. The options are priced from
 * the cart as stored by listShippingOptionsForCartWithPricingWorkflow, which
 * reads it.
 */
export const refreshCartShippingMethodsCartFields = [
  "id",
  "completed_at",
  "total",
  "currency_code",
  "region_id",
  "sales_channel_id",
  "shipping_address.*",
  "items.requires_shipping",
  "items.variant.product.shipping_profile.id",
  "shipping_methods.id",
  "shipping_methods.shipping_option_id",
  "shipping_methods.data",
  "shipping_methods.amount",
]

export const refreshCartShippingMethodsWorkflowId =
  "refresh-cart-shipping-methods"
/**
 * This workflow refreshes a cart's shipping methods, ensuring that their associated shipping options can still be used on the cart,
 * and retrieve their correct pricing after a cart update. This workflow is used by the {@link refreshCartItemsWorkflow}.
 *
 * You can use this workflow within your own customizations or custom workflows, allowing you to refresh the cart's shipping method after making updates to the cart.
 *
 * @example
 * const { result } = await refreshCartShippingMethodsWorkflow(container)
 * .run({
 *   input: {
 *     cart_id: "cart_123",
 *   }
 * })
 *
 * @summary
 *
 * Refresh a cart's shipping methods after an update.
 *
 * @property hooks.validate - This hook is executed before all operations. You can consume this hook to perform any custom validation. If validation fails, you can throw an error to stop the workflow execution.
 */
export const refreshCartShippingMethodsWorkflow = createWorkflow(
  {
    name: refreshCartShippingMethodsWorkflowId,
    idempotent: false,
  },
  (
    input: WorkflowData<
      RefreshCartShippingMethodsWorkflowInput & AdditionalData
    >
  ) => {
    const shouldExecute = transform({ input }, ({ input }) => {
      if (input.cart) {
        return !!input.cart.shipping_methods?.length
      }

      return !!input.cart_id
    })

    const cartId = transform({ input }, ({ input }) => {
      return input.cart_id ?? input.cart?.id
    })

    // Pagly: the lock is taken before the cart is read, so the read sees what
    // the methods are judged by while no other refresh can change it.
    acquireLockStep({
      key: cartId,
      timeout: 2,
      ttl: 10,
    })

    // Pagly: a cart that was handed in with the fields this refresh judges by
    // is used as it is. It was read anew for every cart that has a shipping
    // method.
    const fetchCart = when(
      "fetch-cart",
      { shouldExecute, input },
      ({ shouldExecute, input }) => {
        const cart = input.cart
        const handedInFull =
          !!cart &&
          Array.isArray(cart.items) &&
          cart.items.every(
            (item) =>
              !item ||
              ("requires_shipping" in item &&
                (!item.variant ||
                  item.variant.product?.shipping_profile !== undefined))
          ) &&
          Array.isArray(cart.shipping_methods) &&
          cart.shipping_methods.every(
            (method) =>
              !method || ("shipping_option_id" in method && "data" in method)
          )

        return shouldExecute && !handedInFull
      }
    ).then(() => {
      const { data: cart } = useQueryGraphStep({
        entity: "cart",
        fields: refreshCartShippingMethodsCartFields,
        filters: { id: cartId },
        options: {
          throwIfKeyNotFound: true,
          isList: false,
        },
      }).config({ name: "get-cart" })

      return cart
    })

    // Pagly: a handed-in cart whose methods may have moved since it was read
    // gets them read again; its items' profiles stay as handed in.
    const storedMethods = when(
      "refetch-shipping-methods",
      { fetchCart, input },
      ({ fetchCart, input }) =>
        !fetchCart && !!input.cart && !!input.refetch_shipping_methods
    ).then(() => listCartShippingMethodsStep(cartId))

    const cart = transform(
      { fetchCart, input, storedMethods },
      ({ fetchCart, input, storedMethods }) => {
        if (fetchCart) {
          return fetchCart
        }

        return storedMethods
          ? { ...input.cart, shipping_methods: storedMethods }
          : input.cart
      }
    )

    validateCartStep({ cart })

    const listShippingOptionsInput = transform({ cart }, ({ cart }) =>
      (cart.shipping_methods || [])
        .map((shippingMethod) => ({
          id: shippingMethod.shipping_option_id,
          data: shippingMethod.data,
        }))
        .filter(Boolean)
    )

    // Pagly: when the refresh reads the cart itself, the hook gets
    // refreshCartShippingMethodsCartFields. A handed-in cart keeps whatever
    // fields its caller read (refreshCartItemsWorkflow sends
    // cartFieldsForRefreshSteps, which hold the same ones), with the methods
    // replaced when they are read again. It is the caller's read, made before
    // it wrote tax lines or promotions, so its totals may be stale there.
    const validate = createHook("validate", {
      input,
      cart,
    })

    const prepared = when(
      "should-prepare-shipping-methods",
      { listShippingOptionsInput },
      ({ listShippingOptionsInput }) => {
        return !!listShippingOptionsInput?.length
      }
    ).then(() => {
      const shippingOptions =
        listShippingOptionsForCartWithPricingWorkflow.runAsStep({
          input: {
            options: listShippingOptionsInput,
            cart_id: cart.id,
            is_return: false,
            additional_data: input.additional_data,
          },
        })

      // Creates an object on which shipping methods to remove or update depending
      // on the validity of the shipping options for the cart
      const shippingMethodsData = transform(
        { cart, shippingOptions },
        ({ cart, shippingOptions }) => {
          const { shipping_methods: shippingMethods = [], items = [] } = cart

          // Collect profile IDs still required by remaining cart items so that
          // shipping methods for profiles with no matching items can be dropped.
          // Avoid clearing shipping methods for single-method carts.
          // Pagly: the options listed above are already limited to the
          // profiles of the cart's shippable items, so a single method whose
          // profile left the cart is dropped as invalid anyway; this guard only
          // keeps it when no shippable item has a profile (the list is
          // unfiltered then).
          const shouldCleanupOrphanProfiles = shippingMethods.length > 1
          const requiredProfileIds = new Set(
            (items as any[])
              .filter((item) => item.requires_shipping)
              .map((item) => item.variant?.product?.shipping_profile?.id)
              .filter(Boolean)
          )

          const validShippingMethods = shippingMethods.filter(
            (shippingMethod) => {
              // Fetch  the available shipping options for the cart context and find the one associated
              // with the current shipping method
              const shippingOption = shippingOptions.find(
                (shippingOption) =>
                  shippingOption.id === shippingMethod.shipping_option_id
              )

              const shippingOptionPrice =
                shippingOption?.calculated_price?.calculated_amount

              // The shipping method is only valid if both the shipping option and the price is found
              // for the context of the cart. The invalid options will lead to a deleted shipping method
              if (
                !isPresent(shippingOption) ||
                !isDefined(shippingOptionPrice)
              ) {
                return false
              }

              // Remove shipping methods whose profile is no longer required by any remaining item.
              const profileId = shippingOption.shipping_profile_id
              if (
                shouldCleanupOrphanProfiles &&
                profileId &&
                !requiredProfileIds.has(profileId)
              ) {
                return false
              }

              return true
            }
          )

          const shippingMethodIds = shippingMethods.map((sm) => sm.id)
          const validShippingMethodIds = validShippingMethods.map((sm) => sm.id)
          const invalidShippingMethodIds = shippingMethodIds.filter(
            (id) => !validShippingMethodIds.includes(id)
          )

          const shippingMethodsToUpdate = validShippingMethods.map(
            (shippingMethod) => {
              const shippingOption = shippingOptions.find(
                (s) => s.id === shippingMethod.shipping_option_id
              )!

              return {
                id: shippingMethod.id,
                shipping_option_id: shippingOption.id,
                name: shippingOption.name,
                amount: shippingOption.calculated_price.calculated_amount,
                is_tax_inclusive:
                  shippingOption.calculated_price
                    .is_calculated_price_tax_inclusive,
              }
            }
          )

          // Pagly: whether a method went or its price moved, so a caller that
          // priced discounts on the old amounts (a shipping code) can redo them.
          const changed =
            invalidShippingMethodIds.length > 0 ||
            shippingMethodsToUpdate.some((update) => {
              const before = shippingMethods.find(
                (sm) => sm.id === update.id
              )?.amount

              return (
                !isDefined(before) ||
                before === null ||
                !MathBN.eq(before, update.amount)
              )
            })

          return {
            shippingMethodsToRemove: invalidShippingMethodIds,
            shippingMethodsToUpdate,
            changed,
          }
        }
      )

      parallelize(
        removeShippingMethodFromCartStep({
          shipping_method_ids: shippingMethodsData.shippingMethodsToRemove,
        }),
        updateShippingMethodsStep(shippingMethodsData.shippingMethodsToUpdate)
      )

      return shippingMethodsData
    })

    releaseLockStep({
      key: cartId,
    })

    // Pagly: `changed` says whether a shipping method was removed or repriced,
    // and `shipping_methods` carries the surviving methods with their updated
    // amounts so callers can update shipping tax lines without stale inputs.
    const result = transform({ prepared }, ({ prepared }) => ({
      changed: !!prepared?.changed,
      shipping_methods: prepared?.shippingMethodsToUpdate ?? [],
    }))

    return new WorkflowResponse(result, {
      hooks: [validate],
    })
  }
)
