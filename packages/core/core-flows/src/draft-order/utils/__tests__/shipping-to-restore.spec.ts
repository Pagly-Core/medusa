import { ChangeActionType } from "@medusajs/framework/utils"
import { getShippingToRestore } from "../shipping-to-restore"

const { SHIPPING_ADD, SHIPPING_UPDATE } = ChangeActionType

/** A change from one way to ship to another, by option, amount and what else it keeps. */
const change = (
  ordering: number,
  [oldOption, oldAmount]: [string, number],
  [newOption, newAmount]: [string, number],
  details: object = {},
  reference_id = "ordsm_1"
) =>
  ({
    ordering,
    action: SHIPPING_UPDATE,
    reference_id,
    details: {
      old_shipping_option_id: oldOption,
      new_shipping_option_id: newOption,
      old_amount: oldAmount,
      new_amount: newAmount,
      old_is_custom_amount: false,
      new_is_custom_amount: true,
      old_is_tax_inclusive: true,
      new_is_tax_inclusive: true,
      ...details,
    },
  } as any)
const north = { branch: "north" }

describe("getShippingToRestore", () => {
  it("puts back what the first change found, name and data too", () => {
    const actions = [
      change(3, ["so_2", 9], ["so_3", 9], {
        old_name: "Express",
        new_name: "Courier",
        old_data: null,
        new_data: null,
      }),
      // Only another price: it says nothing of names.
      change(1, ["so_1", 5], ["so_1", 7]),
      change(2, ["so_1", 7], ["so_2", 9], {
        old_name: "Standard",
        new_name: "Express",
        old_data: north,
        new_data: null,
      }),
    ]

    expect(getShippingToRestore(actions, ["ordsm_1"])).toEqual([
      {
        id: "ordsm_1",
        before: {
          shipping_option_id: "so_1",
          amount: 5,
          is_custom_amount: false,
          is_tax_inclusive: true,
          name: "Standard",
          data: north,
        },
        after: {
          shipping_option_id: "so_3",
          amount: 9,
          is_custom_amount: true,
          is_tax_inclusive: true,
          name: "Courier",
          data: null,
        },
      },
    ])
  })

  it("puts back that it had no data", () => {
    const [{ before }] = getShippingToRestore(
      [
        change(1, ["so_1", 5], ["so_2", 9], {
          old_name: "Standard",
          new_name: "Express",
          old_data: null,
          new_data: null,
        }),
      ],
      ["ordsm_1"]
    )
    expect(before).toMatchObject({ name: "Standard", data: null })
  })

  it("leaves the name alone when no change kept it", () => {
    const [{ before, after }] = getShippingToRestore(
      [change(1, ["so_1", 5], ["so_2", 9])],
      ["ordsm_1"]
    )
    expect([before.name, before.data, after.name, after.data]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ])
    expect(before.shipping_option_id).toEqual("so_1")
  })

  it("gives nothing for a way to ship the edit added", () => {
    const actions = [
      { ordering: 1, action: SHIPPING_ADD, reference_id: "ordsm_2" } as any,
      change(2, ["so_1", 5], ["so_2", 9], {}, "ordsm_2"),
    ]
    expect(getShippingToRestore(actions, ["ordsm_1"])).toEqual([])
    expect(getShippingToRestore(undefined, ["ordsm_1"])).toEqual([])
  })
})
