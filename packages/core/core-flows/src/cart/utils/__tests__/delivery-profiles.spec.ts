import { getDeliveryShippingProfileIds } from "../delivery-profiles"

const option = (
  profileId: string | null,
  rules: { attribute: string; operator?: string; value: unknown }[] = []
) => ({ shipping_profile_id: profileId, rules })

const channelOf = (
  ...sets: { type?: string | null; options: ReturnType<typeof option>[] }[]
) => ({
  stock_locations: [
    {
      fulfillment_sets: sets.map(({ type, options }) => ({
        type,
        service_zones: [{ shipping_options: options }],
      })),
    },
  ],
})

describe("getDeliveryShippingProfileIds", () => {
  it("lists the profiles with an outbound option shown in the store outside a pickup set", () => {
    expect(
      getDeliveryShippingProfileIds(
        channelOf(
          {
            type: "shipping",
            options: [
              option("sp_default"),
              option("sp_furniture", [{ attribute: "is_return", operator: "eq", value: "false" }]),
              option("sp_default"),
            ],
          },
          { type: "pickup", options: [option("sp_workshops"), option("sp_default")] }
        )
      ).sort()
    ).toEqual(["sp_default", "sp_furniture"])
  })

  it("counts a carrier's branch pickup, which sends the parcel to the branch, as a delivery", () => {
    expect(
      getDeliveryShippingProfileIds(
        channelOf({
          type: "pickup",
          options: [
            {
              ...option("sp_branch_only"),
              data: { carrier: "ues", method: "pickup_point", pickup_point: true },
            } as any,
            { ...option("sp_workshops"), data: { pickup_point: false } } as any,
          ],
        })
      )
    ).toEqual(["sp_branch_only"])
  })

  // Review of #119: a rule counts by its operator, as the fulfillment module matches it.
  it("reads a rule by its operator: only an eq rule makes a return or a hidden option", () => {
    expect(
      getDeliveryShippingProfileIds(
        channelOf({
          type: "shipping",
          options: [
            option("sp_not_return", [
              { attribute: "is_return", operator: "ne", value: "true" },
            ]),
            option("sp_hidden", [
              { attribute: "enabled_in_store", operator: "ne", value: "true" },
            ]),
            option("sp_return", [
              { attribute: "is_return", operator: "eq", value: "true" },
            ]),
          ],
        })
      )
    ).toEqual(["sp_not_return"])
  })

  it("leaves out a profile offered only for pickup", () => {
    expect(
      getDeliveryShippingProfileIds(
        channelOf({ type: "pickup", options: [option("sp_workshops")] })
      )
    ).toEqual([])
  })

  it("leaves out a profile whose only delivery is a return or hidden from the store", () => {
    expect(
      getDeliveryShippingProfileIds(
        channelOf({
          type: "shipping",
          options: [
            option("sp_workshops", [{ attribute: "is_return", operator: "eq", value: "true" }]),
            option("sp_workshops", [
              { attribute: "enabled_in_store", operator: "eq", value: "false" },
            ]),
          ],
        })
      )
    ).toEqual([])
  })

  it("delivers nothing for a channel that can't be read, or with nothing in it", () => {
    expect(getDeliveryShippingProfileIds(undefined)).toEqual([])
    expect(getDeliveryShippingProfileIds(null)).toEqual([])
    expect(getDeliveryShippingProfileIds({ stock_locations: [null] })).toEqual([])
    expect(
      getDeliveryShippingProfileIds(
        channelOf({ type: "shipping", options: [option(null)] })
      )
    ).toEqual([])
  })
})
