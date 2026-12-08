import type { AdditionalData } from "@medusajs/framework/types"
import {
  ApplicationMethodTargetType,
  isDefined,
  PromotionActions,
  PromotionStatus,
} from "@medusajs/framework/utils"
import {
  createHook,
  createWorkflow,
  transform,
  when,
  WorkflowData,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { useQueryGraphStep } from "../../common"
import { acquireLockStep, releaseLockStep } from "../../locking"
import {
  updateCartItemsTranslationsStep,
  updateLineItemsStep,
  validateCartStep,
} from "../steps"
import { cartFieldsForRefreshSteps } from "../utils/fields"
import { pricingContextResult } from "../utils/schemas"
import { getVariantsAndItemsWithPrices } from "./get-variants-and-items-with-prices"
import { refreshCartShippingMethodsWorkflow } from "./refresh-cart-shipping-methods"
import { refreshPaymentCollectionForCartWorkflow } from "./refresh-payment-collection"
import { updateCartPromotionsWorkflow } from "./update-cart-promotions"
import { updateTaxLinesWorkflow } from "./update-tax-lines"
import { upsertTaxLinesWorkflow } from "./upsert-tax-lines"

/**
 * The details of the cart to refresh.
 */
export type RefreshCartItemsWorkflowInput = {
  /**
   * The cart's ID.
   */
  cart_id: string
  /**
   * The promotion codes applied on the cart.
   * These promotion codes will replace previously applied codes.
   */
  promo_codes?: string[]
  /**
   * Force refresh the cart items
   */
  force_refresh?: boolean

  /**
   * The items to refresh.
   */
  items?: any[]

  /**
   * The shipping methods to refresh.
   */
  shipping_methods?: any[]

  /**
   * Whether to force re-calculating tax amounts, which
   * may include sending requests to a third-part tax provider, depending
   * on the configurations of the cart's tax region.
   */
  force_tax_calculation?: boolean

  /**
   * The new locale code to update cart items translations.
   * When provided, all cart items will be re-translated using this locale.
   */
  locale?: string
}

/**
 * The ID of the {@link refreshCartItemsWorkflow}.
 *
 * @since 2.13.7
 */
export const refreshCartItemsWorkflowId = "refresh-cart-items"
/**
 * This workflow refreshes a cart to ensure its prices, promotion codes, taxes, and other details are applied correctly. It's useful
 * after making a chnge to a cart, such as after adding an item to the cart or adding a promotion code.
 *
 * This workflow is used by other cart-related workflows, such as the {@link addToCartWorkflow} after an item
 * is added to the cart.
 *
 * You can use this workflow within your own customizations or custom workflows, allowing you to refresh the cart after making updates to it in your
 * custom flows.
 *
 * @example
 * const { result } = await refreshCartItemsWorkflow(container)
 * .run({
 *   input: {
 *     cart_id: "cart_123",
 *   }
 * })
 *
 * @summary
 *
 * Refresh a cart's details after an update.
 *
 * @property hooks.setPricingContext - This hook is executed before the cart is refreshed. You can consume this hook to return any custom context useful for the prices retrieval of the variants in the cart.
 *
 * For example, assuming you have the following custom pricing rule:
 *
 * ```json
 * {
 *   "attribute": "location_id",
 *   "operator": "eq",
 *   "value": "sloc_123",
 * }
 * ```
 *
 * You can consume the `setPricingContext` hook to add the `location_id` context to the prices calculation:
 *
 * ```ts
 * import { refreshCartItemsWorkflow } from "@medusajs/medusa/core-flows";
 * import { StepResponse } from "@medusajs/workflows-sdk";
 *
 * refreshCartItemsWorkflow.hooks.setPricingContext((
 *   { cart, items, additional_data }, { container }
 * ) => {
 *   return new StepResponse({
 *     location_id: "sloc_123", // Special price for in-store purchases
 *   });
 * });
 * ```
 *
 * The variants' prices will now be retrieved using the context you return.
 *
 * :::note
 *
 * Learn more about prices calculation context in the [Prices Calculation](https://docs.medusajs.com/resources/commerce-modules/pricing/price-calculation) documentation.
 *
 * :::
 *
 */
export const refreshCartItemsWorkflow = createWorkflow(
  {
    name: refreshCartItemsWorkflowId,
    idempotent: false,
  },
  (input: WorkflowData<RefreshCartItemsWorkflowInput & AdditionalData>) => {
    acquireLockStep({
      key: input.cart_id,
      timeout: 2,
      ttl: 10,
    })

    const setPricingContext = createHook(
      "setPricingContext",
      {
        cart_id: input.cart_id,
        items: input.items,
        additional_data: input.additional_data,
      },
      {
        resultValidator: pricingContextResult,
      }
    )
    const setPricingContextResult = setPricingContext.getResult()

    when("force-refresh-calculate-prices", { input }, ({ input }) => {
      return !!input.force_refresh
    }).then(() => {
      const { data: cart } = useQueryGraphStep({
        entity: "cart",
        fields: cartFieldsForRefreshSteps,
        filters: { id: input.cart_id },
        pagination: {
          take: 1,
        },
        options: {
          isList: false,
        },
      })

      validateCartStep({ cart })

      const { lineItems } = getVariantsAndItemsWithPrices.runAsStep({
        input: {
          cart,
          setPricingContextResult: setPricingContextResult!,
        },
      })

      updateLineItemsStep({
        id: cart.id,
        items: lineItems,
      })
    })

    const { data: refetchedCart } = useQueryGraphStep({
      entity: "cart",
      fields: cartFieldsForRefreshSteps,
      filters: { id: input.cart_id },
      options: { isList: false },
    }).config({ name: "refetch-cart" })

    // Pagly: keep item tax lines current before promotions so item subtotal /
    // original_total reflect any newly added items or region/address changes.
    // Shipping tax lines run after the single post-promotion shipping refresh.
    when("force-refresh-update-tax-lines", { input }, ({ input }) => {
      return !!input.force_refresh
    }).then(() => {
      updateTaxLinesWorkflow.runAsStep({
        input: { cart_id: input.cart_id },
      })
    })

    when("force-refresh-upsert-item-tax-lines", { input }, ({ input }) => {
      return !input.force_refresh && !!input.items?.length
    }).then(() => {
      upsertTaxLinesWorkflow.runAsStep({
        input: transform(
          { refetchedCart, input },
          ({ refetchedCart, input }) => {
            return {
              cart: refetchedCart,
              items: input.items ?? [],
              shipping_methods: [],
              force_tax_calculation: input.force_tax_calculation,
            }
          }
        ),
      })
    })

    const cartPromoCodes = transform(
      { refetchedCart, input },
      ({ refetchedCart, input }) => {
        if (isDefined(input.promo_codes)) {
          return input.promo_codes
        } else {
          return (refetchedCart.promotions ?? [])
            .map((p) => p?.code)
            .filter(Boolean)
        }
      }
    )

    // Pagly: discounts are recalculated only when one can be on the cart: a
    // code given or on the cart, an adjustment to drop or keep, or a live
    // automatic promotion in the store. Otherwise the recalculation (a full
    // cart read with totals) computes nothing.
    const cartHoldsPromotions = transform(
      { refetchedCart, cartPromoCodes },
      ({ refetchedCart, cartPromoCodes }) => {
        const hasAdjustments = (lines?: any[] | null) =>
          !!lines?.some((line) => !!line?.adjustments?.length)

        return (
          !!cartPromoCodes?.length ||
          !!refetchedCart.promotions?.length ||
          hasAdjustments(refetchedCart.items) ||
          hasAdjustments(refetchedCart.shipping_methods)
        )
      }
    )

    const automaticPromotions = when(
      "should-look-up-automatic-promotions",
      { cartHoldsPromotions },
      ({ cartHoldsPromotions }) => !cartHoldsPromotions
    ).then(() => {
      const { data } = useQueryGraphStep({
        entity: "promotion",
        fields: ["id"],
        filters: { is_automatic: true, status: PromotionStatus.ACTIVE },
        pagination: { take: 1 },
      }).config({ name: "get-automatic-promotion" })

      return data
    })

    const shouldUpdatePromotions = transform(
      { cartHoldsPromotions, automaticPromotions },
      ({ cartHoldsPromotions, automaticPromotions }) =>
        cartHoldsPromotions || !!automaticPromotions?.length
    )

    when(
      "should-update-cart-promotions",
      { shouldUpdatePromotions },
      ({ shouldUpdatePromotions }) => shouldUpdatePromotions
    ).then(() => {
      const updatePromotionsInput = transform(
        { input, refetchedCart, cartPromoCodes },
        ({ input, refetchedCart, cartPromoCodes }) => {
          const itemsTaxUpdated = !!input.force_refresh || !!input.items?.length

          return {
            cart_id: input.cart_id,
            ...(itemsTaxUpdated ? {} : { cart: refetchedCart }),
            promo_codes: cartPromoCodes,
            action: PromotionActions.REPLACE,
            force_refresh_payment_collection: false,
          }
        }
      )

      updateCartPromotionsWorkflow.runAsStep({
        input: updatePromotionsInput,
      })
    })

    // Pagly: skip shipping refresh completely when the cart has no shipping
    // methods (CART-H1). When methods exist, run once after promotions so
    // free-over shipping reads post-discount item totals, then upsert shipping
    // tax lines and re-run promotions only if shipping changed and a
    // shipping-targeted promotion exists.
    const hasShippingMethods = transform(
      { refetchedCart },
      ({ refetchedCart }) => !!refetchedCart.shipping_methods?.length
    )

    const repricedShipping = when(
      "should-refresh-cart-shipping-methods",
      { hasShippingMethods },
      ({ hasShippingMethods }) => hasShippingMethods
    ).then(() => {
      const refreshShippingInput = transform(
        { input, refetchedCart, shouldUpdatePromotions },
        ({ input, refetchedCart, shouldUpdatePromotions }) => {
          const cartTotalsMayHaveChanged =
            shouldUpdatePromotions ||
            !!input.force_refresh ||
            !!input.items?.length

          // Pagly: the cart read above carries the items' shipping profiles,
          // which this workflow doesn't rewrite after that read (a writer
          // outside the cart's lock could; the options are still priced from
          // the cart as stored). The tax lines and promotions written since
          // may have moved the methods' amounts: a free-over price reads the
          // discounted items total (repriceCartShippingAfterPromotions), and
          // another request that doesn't hold the cart's lock (a standalone
          // upsertTaxLinesWorkflow, say) may have changed the cart. So when
          // anything was written since, the methods alone are read again,
          // for one statement, and judged as stored.
          return {
            cart: refetchedCart,
            refetch_shipping_methods: cartTotalsMayHaveChanged,
            additional_data: input.additional_data,
          }
        }
      )

      return refreshCartShippingMethodsWorkflow.runAsStep({
        input: refreshShippingInput,
      })
    })

    const shippingChanged = transform(
      { repricedShipping },
      ({ repricedShipping }) => !!repricedShipping?.changed
    )

    const shippingMethodsForTax = transform(
      { input, repricedShipping, shippingChanged },
      ({ input, repricedShipping, shippingChanged }) => {
        const survivingMethods = repricedShipping?.shipping_methods

        if (!survivingMethods?.length) {
          return []
        }

        if (shippingChanged) {
          return survivingMethods
        }

        if (input.force_refresh || !input.shipping_methods?.length) {
          return []
        }

        const requestedIds = new Set(
          input.shipping_methods.map((method) => method?.id).filter(Boolean)
        )

        return survivingMethods.filter((method) => requestedIds.has(method.id))
      }
    )

    when(
      "should-upsert-shipping-tax-lines",
      { shippingMethodsForTax },
      ({ shippingMethodsForTax }) => !!shippingMethodsForTax.length
    ).then(() => {
      // `upsertTaxLinesWorkflow` returns void, whose `WorkflowData<void>` type
      // omits `.config`, even though the step proxy supports it at runtime.
      ;(
        upsertTaxLinesWorkflow.runAsStep({
          input: transform(
            { input, shippingMethodsForTax },
            ({ input, shippingMethodsForTax }) => ({
              cart_id: input.cart_id,
              items: [],
              shipping_methods: shippingMethodsForTax,
              force_tax_calculation: input.force_tax_calculation,
            })
          ),
        }) as any
      ).config({ name: "upsert-shipping-tax-lines" })
    })

    // Pagly: a second promotion pass is needed when a shipping price moved OR
    // when shipping tax lines were just upserted on an automatic/forced-tax
    // cart (e.g. newly added tax-inclusive shipping whose subtotal drops once
    // tax lines land), provided a shipping adjustment or shipping-targeted
    // promotion applies.
    const shippingPriceOrTaxUpdated = transform(
      { input, refetchedCart, shippingChanged, shippingMethodsForTax },
      ({ input, refetchedCart, shippingChanged, shippingMethodsForTax }) =>
        shippingChanged ||
        (!!shippingMethodsForTax.length &&
          (!!input.force_tax_calculation ||
            !!refetchedCart.region?.automatic_taxes))
    )

    const hasExistingShippingAdjustments = transform(
      { refetchedCart },
      ({ refetchedCart }) =>
        !!refetchedCart.shipping_methods?.some(
          (method) => !!method?.adjustments?.length
        )
    )

    const shippingTargetedPromotions = when(
      "should-check-shipping-targeted-promotions",
      {
        shouldUpdatePromotions,
        shippingPriceOrTaxUpdated,
        hasExistingShippingAdjustments,
      },
      ({
        shouldUpdatePromotions,
        shippingPriceOrTaxUpdated,
        hasExistingShippingAdjustments,
      }) =>
        shouldUpdatePromotions &&
        shippingPriceOrTaxUpdated &&
        !hasExistingShippingAdjustments
    ).then(() => {
      const promotionFilters = transform(
        { cartPromoCodes },
        ({ cartPromoCodes }) => ({
          status: PromotionStatus.ACTIVE,
          ...(cartPromoCodes?.length
            ? { $or: [{ is_automatic: true }, { code: cartPromoCodes }] }
            : { is_automatic: true }),
        })
      )

      const { data } = useQueryGraphStep({
        entity: "promotion",
        fields: ["id", "application_method.target_type"],
        filters: promotionFilters,
      }).config({ name: "get-shipping-targeted-promotions" })

      return data
    })

    when(
      "should-rerun-shipping-promotions",
      {
        shouldUpdatePromotions,
        shippingPriceOrTaxUpdated,
        hasExistingShippingAdjustments,
        shippingTargetedPromotions,
      },
      ({
        shouldUpdatePromotions,
        shippingPriceOrTaxUpdated,
        hasExistingShippingAdjustments,
        shippingTargetedPromotions,
      }) =>
        shouldUpdatePromotions &&
        shippingPriceOrTaxUpdated &&
        (hasExistingShippingAdjustments ||
          !!shippingTargetedPromotions?.some(
            (promotion) =>
              promotion?.application_method?.target_type ===
              ApplicationMethodTargetType.SHIPPING_METHODS
          ))
    ).then(() => {
      updateCartPromotionsWorkflow
        .runAsStep({
          input: {
            cart_id: input.cart_id,
            promo_codes: cartPromoCodes,
            action: PromotionActions.REPLACE,
            force_refresh_payment_collection: false,
          },
        })
        .config({ name: "update-cart-shipping-promotions" })
    })

    when("should-update-item-translations", { input }, ({ input }) => {
      return !!input.locale
    }).then(() => {
      updateCartItemsTranslationsStep({
        cart_id: input.cart_id,
        locale: input.locale!,
        items: refetchedCart.items,
      })
    })

    const beforeRefreshingPaymentCollection = createHook(
      "beforeRefreshingPaymentCollection",
      { input }
    )

    // Pagly: pass cart_id rather than the pre-promotion refetchedCart so
    // payment-collection amount math always reads final post-promotion,
    // post-shipping, post-tax, and post-loyalty totals from the database.
    when(
      "should-refresh-payment-collection",
      { refetchedCart },
      ({ refetchedCart }) => !!refetchedCart.payment_collection
    ).then(() => {
      refreshPaymentCollectionForCartWorkflow.runAsStep({
        input: { cart_id: input.cart_id },
      })
    })

    releaseLockStep({
      key: input.cart_id,
    })

    return new WorkflowResponse(refetchedCart, {
      hooks: [setPricingContext, beforeRefreshingPaymentCollection] as const,
    })
  }
)
