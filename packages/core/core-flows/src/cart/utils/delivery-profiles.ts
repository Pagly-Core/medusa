/**
 * Pagly: which shipping profiles a sales channel can deliver, as free
 * shipping over an amount counts them.
 *
 * A line whose profile is offered only for pickup (a workshop seat picked up
 * at the shop) still requires shipping in core's sense, since it needs a
 * pickup method, but it is never sent anywhere. It doesn't count toward a
 * "free over an amount" threshold (Albura checkout sweep C-06, 2026-12-01:
 * "Los talleres no se envían"). The rule doesn't depend on the address, so
 * the storefront's free-shipping bar, drawn before an address is typed, and
 * the price charged agree.
 */

/** The fields `getDeliveryShippingProfileIds` reads, from a `sales_channels` query. */
export const deliveryProfileFields = [
  "id",
  "stock_locations.fulfillment_sets.type",
  "stock_locations.fulfillment_sets.service_zones.shipping_options.shipping_profile_id",
  "stock_locations.fulfillment_sets.service_zones.shipping_options.data",
  "stock_locations.fulfillment_sets.service_zones.shipping_options.rules.attribute",
  "stock_locations.fulfillment_sets.service_zones.shipping_options.rules.operator",
  "stock_locations.fulfillment_sets.service_zones.shipping_options.rules.value",
]

/**
 * The cache of the `sales_channels` read with `deliveryProfileFields`: the
 * entities it walks are selected without their ids, or through link rows, so
 * computation can't see them. A change to any of them busts it.
 */
export const deliveryProfilesCacheOptions = {
  cache: {
    enable: true,
    tags: [
      "SalesChannel:list:*",
      "LinkSalesChannelStockLocation:list:*",
      "LinkLocationFulfillmentSet:list:*",
      "FulfillmentSet:list:*",
      "ServiceZone:list:*",
      "ShippingOption:list:*",
      "ShippingOptionRule:list:*",
    ],
    computeAutomaticTags: true,
  },
}

type OptionRule = {
  attribute?: string | null
  operator?: string | null
  value?: unknown
} | null

export type DeliveryOptionsOfChannel = {
  stock_locations?:
    | ({
        fulfillment_sets?:
          | ({
              type?: string | null
              service_zones?:
                | ({
                    shipping_options?:
                      | ({
                          shipping_profile_id?: string | null
                          data?: Record<string, unknown> | null
                          rules?: OptionRule[] | null
                        } | null)[]
                      | null
                  } | null)[]
                | null
            } | null)[]
          | null
      } | null)[]
    | null
}

/** What the store's own listing knows of a shopper: an outbound option, shown in the store. */
const STORE_CONTEXT: Readonly<Record<string, string>> = {
  is_return: "false",
  enabled_in_store: "true",
}

const listOf = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [value]

/**
 * Whether the option is shown to a shopper: each of its rules on what the
 * store's listing knows (`is_return`, `enabled_in_store`) holds by its
 * operator, as the fulfillment module matches them. Rules on anything else
 * (a customer group) don't decide whether a profile is delivered.
 */
const shownInStore = (rules: OptionRule[] | null | undefined) =>
  (rules ?? []).every((rule) => {
    const known = rule?.attribute ? STORE_CONTEXT[rule.attribute] : undefined
    if (known === undefined) {
      return true
    }

    switch (rule!.operator) {
      case "eq":
        return String(rule!.value) === known
      case "ne":
        return String(rule!.value) !== known
      case "in":
        return listOf(rule!.value).map(String).includes(known)
      case "nin":
        return !listOf(rule!.value).map(String).includes(known)
      default:
        // An operator the listing can't hold against a value of text.
        return false
    }
  })

/**
 * The shipping profiles the sales channel offers a delivery for: those with
 * at least one outbound option shown in the store that sends the parcel. An
 * option sends unless its fulfillment set is a pickup one; a carrier's branch
 * pickup sits with the pickups but sends the parcel to the branch, and says
 * so in its data (`pickup_point: true`, as Pagly's carriers write it). A
 * profile offered only for pickup at the store's own places, or with no
 * option at all, isn't among them. A channel that can't be read delivers
 * none.
 */
export const getDeliveryShippingProfileIds = (
  salesChannel: DeliveryOptionsOfChannel | null | undefined
): string[] => {
  const profileIds = new Set<string>()

  for (const location of salesChannel?.stock_locations ?? []) {
    for (const fulfillmentSet of location?.fulfillment_sets ?? []) {
      if (!fulfillmentSet) {
        continue
      }

      for (const zone of fulfillmentSet.service_zones ?? []) {
        for (const option of zone?.shipping_options ?? []) {
          if (
            !option?.shipping_profile_id ||
            (fulfillmentSet.type === "pickup" &&
              option.data?.pickup_point !== true) ||
            !shownInStore(option.rules)
          ) {
            continue
          }

          profileIds.add(option.shipping_profile_id)
        }
      }
    }
  }

  return Array.from(profileIds)
}
