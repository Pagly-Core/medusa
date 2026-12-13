import {
  createHook,
  createWorkflow,
  transform,
  WorkflowData,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  useQueryGraphStep,
  useRemoteQueryStep,
  validatePresenceOfStep,
} from "../../common"
import { salesChannelStockLocationCacheTags } from "../../common/utils/fields"
import { cartFieldsForPricingContext } from "../utils/fields"
import {
  AdditionalData,
  BigNumberInput,
  ListShippingOptionsForCartWorkflowInput,
} from "@medusajs/framework/types"
import {
  deduplicate,
  filterObjectByKeys,
  isDefined,
  MathBN,
} from "@medusajs/framework/utils"
import {
  pricingContextResult,
  shippingOptionsContextResult,
} from "../utils/schemas"
import { getTranslatedShippingOptionsStep } from "../../common/steps/get-translated-shipping-option"
import {
  filterCartItemsByShippingProfile,
  getCartShippingProfileIds,
} from "../utils/filter-items-by-shipping-profile"
import { getShippableItemTotal } from "../utils/shippable-item-total"
import {
  freeShippingStoreFields,
  freeShippingStorePagination,
  getFreeShippingExcludedProductIds,
} from "../utils/free-shipping-exceptions"
import { pickupHasStock } from "../utils/pickup-has-stock"
import {
  deliveryProfileFields,
  deliveryProfilesCacheOptions,
  getDeliveryShippingProfileIds,
} from "../utils/delivery-profiles"

const cartFields = [
  ...cartFieldsForPricingContext,
  "items.*",
  // Pagly: each line's product profile, for the shipping profile filter below.
  "items.variant.product.shipping_profile.id",
  "items.variant.manage_inventory",
  "items.variant.allow_backorder",
  "items.variant.inventory_items.inventory_item_id",
  "items.variant.inventory_items.required_quantity",
  "items.variant.inventory_items.inventory.requires_shipping",
  "items.variant.inventory_items.inventory.location_levels.*",
]

export const listShippingOptionsForCartWorkflowId =
  "list-shipping-options-for-cart"
/**
 * This workflow lists the shipping options of a cart. It's executed by the
 * [List Shipping Options Store API Route](https://docs.medusajs.com/api/store/shipping-options/list-shipping-options-for-cart).
 *
 * :::note
 *
 * This workflow doesn't retrieve the calculated prices of the shipping options. If you need to retrieve the prices of the shipping options,
 * use the {@link listShippingOptionsForCartWithPricingWorkflow} workflow.
 *
 * :::
 *
 * You can use this workflow within your own customizations or custom workflows, allowing you to wrap custom logic around to retrieve the shipping options of a cart
 * in your custom flows.
 *
 * @example
 * const { result } = await listShippingOptionsForCartWorkflow(container)
 * .run({
 *   input: {
 *     cart_id: "cart_123",
 *     option_ids: ["so_123"]
 *   }
 * })
 *
 * @summary
 *
 * List a cart's shipping options.
 *
 * @property hooks.setPricingContext - This hook is executed before the shipping options are retrieved. You can consume this hook to return any custom context useful for the prices retrieval of shipping options.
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
 * import { listShippingOptionsForCartWorkflow } from "@medusajs/medusa/core-flows";
 * import { StepResponse } from "@medusajs/workflows-sdk";
 *
 * listShippingOptionsForCartWorkflow.hooks.setPricingContext((
 *   { cart, fulfillmentSetIds, additional_data }, { container }
 * ) => {
 *   return new StepResponse({
 *     location_id: "sloc_123", // Special price for in-store purchases
 *   });
 * });
 * ```
 *
 * The shipping options' prices will now be retrieved using the context you return.
 *
 * :::note
 *
 * Learn more about prices calculation context in the [Prices Calculation](https://docs.medusajs.com/resources/commerce-modules/pricing/price-calculation) documentation.
 *
 * :::
 *
 * @property hooks.setShippingOptionsContext - This hook is executed after the cart is retrieved and before the shipping options are queried. You can consume this hook to return any custom context useful for the shipping options retrieval.
 *
 * For example, you can consume the hook to add the customer Id to the context:
 *
 * ```ts
 * import { listShippingOptionsForCartWithPricingWorkflow } from "@medusajs/medusa/core-flows"
 * import { StepResponse } from "@medusajs/workflows-sdk"
 *
 * listShippingOptionsForCartWithPricingWorkflow.hooks.setShippingOptionsContext(
 *   async ({ cart }, { container }) => {
 *
 *     if (cart.customer_id) {
 *       return new StepResponse({
 *         customer_id: cart.customer_id,
 *       })
 *     }
 *
 *     const query = container.resolve("query")
 *
 *     const { data: carts } = await query.graph({
 *       entity: "cart",
 *       filters: {
 *         id: cart.id,
 *       },
 *       fields: ["customer_id"],
 *     })
 *
 *     return new StepResponse({
 *       customer_id: carts[0].customer_id,
 *     })
 *   }
 * )
 * ```
 *
 * The `customer_id` property will be added to the context along with other properties such as `is_return` and `enabled_in_store`.
 *
 * :::note
 *
 * You should also consume the `setShippingOptionsContext` hook in the {@link listShippingOptionsForCartWithPricingWorkflow} workflow to ensure that the context is consistent when listing shipping options across workflows.
 *
 * :::
 */
export const listShippingOptionsForCartWorkflow = createWorkflow(
  listShippingOptionsForCartWorkflowId,
  (
    input: WorkflowData<
      ListShippingOptionsForCartWorkflowInput & AdditionalData
    >
  ) => {
    const cartQuery = useQueryGraphStep({
      entity: "cart",
      filters: { id: input.cart_id },
      fields: cartFields,
      options: { throwIfKeyNotFound: true },
    }).config({ name: "get-cart" })

    const cart = transform({ cartQuery }, ({ cartQuery }) => cartQuery.data[0])

    validatePresenceOfStep({
      entity: cart,
      fields: ["sales_channel_id", "region_id", "currency_code"],
    })

    // Pagly: the profiles the channel delivers, as free-over counts them
    // (a workshop picked up at the shop counts for nothing). Its own cached
    // read, busted by any change to what it walks.
    const deliveryQuery = useQueryGraphStep({
      entity: "sales_channels",
      filters: { id: cart.sales_channel_id },
      fields: deliveryProfileFields,
      options: deliveryProfilesCacheOptions,
    }).config({ name: "delivery-profiles-query" })

    const deliveryProfileIds = transform(
      { deliveryQuery },
      ({ deliveryQuery }) =>
        getDeliveryShippingProfileIds(deliveryQuery.data[0])
    )

    // Pagly: the products the store's free shipping leaves out, which
    // free-over doesn't count either.
    const freeShippingStoreQuery = useQueryGraphStep({
      entity: "store",
      fields: freeShippingStoreFields,
      // Two are enough to tell "one store" from "several".
      pagination: freeShippingStorePagination,
    }).config({ name: "free-shipping-store-query" })

    const scFulfillmentSetQuery = useQueryGraphStep({
      entity: "sales_channels",
      filters: { id: cart.sales_channel_id },
      fields: [
        "stock_locations.fulfillment_sets.id",
        "stock_locations.id",
        "stock_locations.name",
        "stock_locations.address.*",
      ],
      options: {
        cache: {
          tags: salesChannelStockLocationCacheTags,
          computeAutomaticTags: true,
        },
      },
    }).config({ name: "sales_channels-fulfillment-query" })

    const scFulfillmentSets = transform(
      { scFulfillmentSetQuery },
      ({ scFulfillmentSetQuery }) => scFulfillmentSetQuery.data[0]
    )

    const { fulfillmentSetIds } = transform(
      { scFulfillmentSets },
      ({ scFulfillmentSets }) => {
        const fulfillmentSetIds = new Set<string>()

        scFulfillmentSets.stock_locations.forEach((stockLocation) => {
          stockLocation.fulfillment_sets.forEach((fulfillmentSet) => {
            fulfillmentSetIds.add(fulfillmentSet.id)
          })
        })

        return {
          fulfillmentSetIds: Array.from(fulfillmentSetIds),
        }
      }
    )

    const setPricingContext = createHook(
      "setPricingContext",
      {
        cart: cart,
        fulfillmentSetIds,
        additional_data: input.additional_data,
      },
      {
        resultValidator: pricingContextResult,
      }
    )
    const setPricingContextResult = setPricingContext.getResult()

    const setShippingOptionsContext = createHook(
      "setShippingOptionsContext",
      {
        cart: cart,
        fulfillmentSetIds,
        additional_data: input.additional_data,
      },
      {
        resultValidator: shippingOptionsContextResult,
      }
    )
    const setShippingOptionsContextResult =
      setShippingOptionsContext.getResult()

    const queryVariables = transform(
      {
        input,
        fulfillmentSetIds,
        cart,
        deliveryProfileIds,
        freeShippingStoreQuery,
        setPricingContextResult,
        setShippingOptionsContextResult,
      },
      ({
        input,
        fulfillmentSetIds,
        cart,
        deliveryProfileIds,
        freeShippingStoreQuery,
        setPricingContextResult,
        setShippingOptionsContextResult,
      }) => {
        // Pagly: a cart is offered only its items' shipping profiles' options.
        // Outbound options only: return options aren't chosen per profile.
        const shippingProfileIds = input.is_return
          ? []
          : getCartShippingProfileIds(cart.items)

        return {
          id: input.option_ids,

          context: {
            ...(setShippingOptionsContextResult
              ? setShippingOptionsContextResult
              : {}),
            is_return: input.is_return ? "true" : "false",
            enabled_in_store: !isDefined(input.enabled_in_store)
              ? "true"
              : input.enabled_in_store
              ? "true"
              : "false",
          },

          filters: {
            fulfillment_set_id: fulfillmentSetIds,

            // Pagly: only the options of the profiles its items ship with.
            ...(shippingProfileIds.length
              ? { shipping_profile_id: shippingProfileIds }
              : {}),

            address: {
              country_code: cart.shipping_address?.country_code,
              province_code: cart.shipping_address?.province,
              city: cart.shipping_address?.city,
              postal_expression: cart.shipping_address?.postal_code,
            },
          },

          calculated_price: {
            context: {
              ...filterObjectByKeys(cart, cartFieldsForPricingContext),
              ...(setPricingContextResult ? setPricingContextResult : {}),
              // Pagly: an `item_total` price rule (free over an amount) counts only the lines that ship.
              // Set over the hook's, as adding a method (which has no such hook) prices with it.
              item_total: getShippableItemTotal(
                cart.items,
                deliveryProfileIds,
                getFreeShippingExcludedProductIds(freeShippingStoreQuery.data)
              ),
              currency_code: cart.currency_code,
              region_id: cart.region_id,
              region: cart.region,
              customer_id: cart.customer_id,
              customer: cart.customer,
            },
          },
        }
      }
    )

    const fields = transform(input, ({ fields = [] }) => {
      return deduplicate([
        ...fields,
        "id",
        "name",
        "price_type",
        "service_zone_id",
        "shipping_profile_id",
        "provider_id",
        "data",
        "service_zone.fulfillment_set_id",
        "service_zone.fulfillment_set.type",
        "service_zone.fulfillment_set.location.id",
        "service_zone.fulfillment_set.location.address.*",

        "type.id",
        "type.label",
        "type.description",
        "type.code",

        "provider.id",
        "provider.is_enabled",

        "rules.attribute",
        "rules.value",
        "rules.operator",

        "calculated_price.*",
        "prices.*",
        "prices.price_rules.*",
      ])
    })
    const shippingOptions = useRemoteQueryStep({
      entry_point: "shipping_options",
      fields,
      variables: queryVariables,
    }).config({ name: "shipping-options-query" })

    const shippingOptionsWithPrice = transform(
      { shippingOptions, cart, input, scFulfillmentSets },
      ({ shippingOptions, cart, input, scFulfillmentSets }) =>
        shippingOptions.map((shippingOption) => {
          const price = shippingOption.calculated_price

          const locationId =
            shippingOption.service_zone.fulfillment_set.location.id

          // Pagly: an outbound option serves only its own profile's items, so
          // only their stock at its location counts. A cart with a workshop
          // picked up at the Showroom and a cushion delivered from the
          // Depósito would otherwise flag both. Return options aren't chosen
          // per profile, so they keep checking every item.
          const itemsServed = input.is_return
            ? cart.items
            : filterCartItemsByShippingProfile(
                cart.items,
                shippingOption.shipping_profile_id
              )

          // Pagly: what the option's items need of each inventory item,
          // `required_quantity` units per unit of the line, summed over the
          // lines that draw on the same item (a cushion and a pack of it).
          const neededByInventoryItem = new Map<string, BigNumberInput>()
          const availableByInventoryItem = new Map<string, BigNumberInput>()

          for (const item of itemsServed) {
            if (
              !item.variant?.manage_inventory ||
              item.variant?.allow_backorder
            ) {
              continue
            }

            for (const inventoryItem of item.variant.inventory_items) {
              if (!inventoryItem.inventory.requires_shipping) {
                continue
              }

              const id = inventoryItem.inventory_item_id
              const level = inventoryItem.inventory.location_levels.find(
                (locationLevel) => locationLevel.location_id === locationId
              )

              neededByInventoryItem.set(
                id,
                MathBN.add(
                  neededByInventoryItem.get(id) ?? 0,
                  MathBN.mult(
                    inventoryItem.required_quantity ?? 1,
                    item.quantity
                  )
                )
              )
              availableByInventoryItem.set(id, level?.available_quantity ?? 0)
            }
          }

          // Pagly (decision 2026-12-03, Albura N-67): a pickup point hands
          // over what any of the channel's locations can reserve (the order
          // reserves there, and the fulfilment takes the stock from there),
          // so a Showroom without stock still offers the Depósito's.
          // Deliveries keep checking their own location.
          const isOutboundPickup =
            !input.is_return &&
            shippingOption.service_zone.fulfillment_set.type === "pickup"

          const insufficientInventory = isOutboundPickup
            ? !pickupHasStock({
                items: itemsServed,
                pickupLocationId: locationId,
                channelLocationIds: scFulfillmentSets.stock_locations.map(
                  (stockLocation) => stockLocation.id
                ),
              })
            : Array.from(neededByInventoryItem.entries()).some(([id, needed]) =>
                MathBN.lt(availableByInventoryItem.get(id) ?? 0, needed)
              )

          return {
            ...shippingOption,
            amount: price?.calculated_amount,
            is_tax_inclusive: !!price?.is_calculated_price_tax_inclusive,
            insufficient_inventory: insufficientInventory,
          }
        })
    )

    const translatedShippingOptions = getTranslatedShippingOptionsStep({
      shippingOptions: shippingOptionsWithPrice,
      locale: cart.locale,
    })

    return new WorkflowResponse(translatedShippingOptions as any[], {
      hooks: [setPricingContext, setShippingOptionsContext] as const,
    })
  }
)
