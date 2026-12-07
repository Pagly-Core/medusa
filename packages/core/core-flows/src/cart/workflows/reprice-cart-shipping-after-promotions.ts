import {
  ApplicationMethodTargetType,
  deduplicate,
  PromotionStatus,
} from "@medusajs/framework/utils"
import {
  createWorkflow,
  transform,
  when,
  WorkflowData,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { useQueryGraphStep } from "../../common"
import { acquireLockStep, releaseLockStep } from "../../locking"
import { refreshCartShippingMethodsWorkflow } from "./refresh-cart-shipping-methods"
import { refreshPaymentCollectionForCartWorkflow } from "./refresh-payment-collection"
import {
  updateCartPromotionsWorkflow,
  UpdateCartPromotionsWorkflowInput,
} from "./update-cart-promotions"
import { upsertTaxLinesWorkflow } from "./upsert-tax-lines"

/**
 * The promotion update that just ran on the cart, run again when the cart's
 * shipping prices move.
 */
export type RepriceCartShippingAfterPromotionsWorkflowInput = Omit<
  UpdateCartPromotionsWorkflowInput,
  "cart"
> & {
  /**
   * The cart's ID.
   */
  cart_id: string
}

export const repriceCartShippingAfterPromotionsWorkflowId =
  "reprice-cart-shipping-after-promotions"
/**
 * Pagly: reprices a cart's shipping methods after its discounts changed, since
 * a free-over shipping price (`item_total gte X`) reads the items total after
 * discounts. When a price moved, the promotion update is run once more with
 * the same input, so a shipping discount takes off the new price (a shipping
 * code applied while the method was free gave nothing, and was left off).
 * That second pass leaves the line discounts as they were, so the shipping
 * prices hold still.
 *
 * Run it right after `updateCartPromotionsWorkflow`, with that workflow's
 * input. It returns the codes the second pass skipped, such as a shipping
 * code whose campaign budget can't cover the new price. It refreshes the payment collection last when
 * `force_refresh_payment_collection` is set, so the payment carries the
 * repriced total.
 */
export const repriceCartShippingAfterPromotionsWorkflow = createWorkflow(
  {
    name: repriceCartShippingAfterPromotionsWorkflowId,
    idempotent: false,
  },
  (input: WorkflowData<RepriceCartShippingAfterPromotionsWorkflowInput>) => {
    acquireLockStep({
      key: input.cart_id,
      timeout: 2,
      ttl: 10,
    })

    const { data: cart } = useQueryGraphStep({
      entity: "cart",
      fields: [
        "id",
        "shipping_methods.id",
        "shipping_methods.shipping_option_id",
        "shipping_methods.adjustments.id",
        "promotions.code",
      ],
      filters: { id: input.cart_id },
      options: { isList: false, throwIfKeyNotFound: true },
    }).config({ name: "get-cart-shipping-methods" })

    // Pagly: only a method that comes from a shipping option has a price to
    // look up again. The refresh drops a method with no option as invalid,
    // and looks options up only on a cart with a region and a sales channel,
    // so a cart holding one is left as it is.
    const repriced = when(
      "cart-has-shipping-methods",
      { cart },
      ({ cart }) =>
        !!cart.shipping_methods?.length &&
        cart.shipping_methods.every((method) => !!method?.shipping_option_id)
    ).then(() =>
      refreshCartShippingMethodsWorkflow.runAsStep({
        input: { cart_id: input.cart_id },
      })
    )

    const changed = transform(
      { repriced },
      ({ repriced }) => !!repriced?.changed
    )

    // Pagly: shipping tax lines depend on repriced shipping methods, so upsert
    // them before any second promotion pass reads shipping_method.subtotal.
    when(
      "should-upsert-repriced-shipping-tax-lines",
      { changed, repriced },
      ({ changed, repriced }) => changed && !!repriced?.shipping_methods?.length
    ).then(() => {
      upsertTaxLinesWorkflow.runAsStep({
        input: transform({ input, repriced }, ({ input, repriced }) => ({
          cart_id: input.cart_id,
          items: [],
          shipping_methods: repriced?.shipping_methods ?? [],
        })),
      })
    })

    const hasExistingShippingAdjustments = transform(
      { cart },
      ({ cart }) =>
        !!cart.shipping_methods?.some((method) => !!method?.adjustments?.length)
    )

    // Pagly: only re-run promotions after a shipping price move when an
    // existing shipping adjustment or an active shipping-targeted promotion
    // (automatic or among the cart/input promo codes) can react to it.
    const shippingTargetedPromotions = when(
      "should-check-shipping-targeted-promotions",
      { changed, hasExistingShippingAdjustments },
      ({ changed, hasExistingShippingAdjustments }) =>
        changed && !hasExistingShippingAdjustments
    ).then(() => {
      const promotionFilters = transform({ input, cart }, ({ input, cart }) => {
        const candidateCodes = deduplicate([
          ...(input.promo_codes ?? []),
          ...((cart.promotions ?? [])
            .map((promotion) => promotion?.code)
            .filter(Boolean) as string[]),
        ])

        return {
          status: PromotionStatus.ACTIVE,
          ...(candidateCodes.length
            ? { $or: [{ is_automatic: true }, { code: candidateCodes }] }
            : { is_automatic: true }),
        }
      })

      const { data } = useQueryGraphStep({
        entity: "promotion",
        fields: ["id", "application_method.target_type"],
        filters: promotionFilters,
      }).config({ name: "get-shipping-targeted-promotions" })

      return data
    })

    const secondPass = when(
      "shipping-price-moved",
      {
        changed,
        hasExistingShippingAdjustments,
        shippingTargetedPromotions,
      },
      ({
        changed,
        hasExistingShippingAdjustments,
        shippingTargetedPromotions,
      }) =>
        changed &&
        (hasExistingShippingAdjustments ||
          !!shippingTargetedPromotions?.some(
            (promotion) =>
              promotion?.application_method?.target_type ===
              ApplicationMethodTargetType.SHIPPING_METHODS
          ))
    ).then(() =>
      updateCartPromotionsWorkflow.runAsStep({
        input: {
          cart_id: input.cart_id,
          promo_codes: input.promo_codes,
          action: input.action,
          force_refresh_payment_collection: false,
        },
      })
    )

    const skipped_promo_codes = transform(
      { secondPass },
      ({ secondPass }) => secondPass?.skipped_promo_codes ?? []
    )

    when(
      "should-refresh-payment-collection",
      { input },
      ({ input }) => input.force_refresh_payment_collection === true
    ).then(() => {
      refreshPaymentCollectionForCartWorkflow.runAsStep({
        input: { cart_id: input.cart_id },
      })
    })

    releaseLockStep({
      key: input.cart_id,
    })

    return new WorkflowResponse({ changed, skipped_promo_codes })
  }
)

export const updateCartPromotionsAndShippingWorkflowId =
  "update-cart-promotions-and-shipping"
/**
 * Pagly: the store promotions routes' update. It runs
 * `updateCartPromotionsWorkflow` and then
 * `repriceCartShippingAfterPromotionsWorkflow` as one workflow, under one
 * lock, so a failure while repricing rolls the promotion update back, and
 * the payment collection is refreshed once, after the shipping, when
 * `force_refresh_payment_collection` is set. It reports the codes either
 * pass skipped, once each.
 */
export const updateCartPromotionsAndShippingWorkflow = createWorkflow(
  {
    name: updateCartPromotionsAndShippingWorkflowId,
    idempotent: false,
  },
  (input: WorkflowData<RepriceCartShippingAfterPromotionsWorkflowInput>) => {
    acquireLockStep({
      key: input.cart_id,
      timeout: 2,
      ttl: 10,
    })

    const promotionsInput = transform({ input }, ({ input }) => ({
      ...input,
      force_refresh_payment_collection: false,
    }))

    const firstPass = updateCartPromotionsWorkflow.runAsStep({
      input: promotionsInput,
    })

    const reprice = repriceCartShippingAfterPromotionsWorkflow.runAsStep({
      input,
    })

    const skipped_promo_codes = transform(
      { firstPass, reprice },
      ({ firstPass, reprice }) => {
        const skipped = [
          ...(firstPass?.skipped_promo_codes ?? []),
          ...(reprice?.skipped_promo_codes ?? []),
        ]
        const seen = new Set<string>()
        return skipped.filter(({ code }) => {
          if (seen.has(code)) {
            return false
          }
          seen.add(code)
          return true
        })
      }
    )

    releaseLockStep({
      key: input.cart_id,
    })

    return new WorkflowResponse({ skipped_promo_codes })
  }
)
