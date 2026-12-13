import { BigNumber, MedusaError } from "@medusajs/framework/utils"
import { getCartShippingProfileIds } from "../filter-items-by-shipping-profile"
import { getShippableItemTotal } from "../shippable-item-total"

/** The profiles the store delivers: every profile these lines use. */
const DELIVERING = ["sp_default", "sp_furniture"]

/** A cart line as the shipping workflows read it. */
const lineOf = (
  total: unknown,
  requiresShipping: boolean | null = true,
  profileId: string | null = "sp_default",
  id?: string
) => ({
  ...(id ? { id } : {}),
  requires_shipping: requiresShipping,
  total,
  variant: {
    product: { shipping_profile: profileId ? { id: profileId } : null },
  },
})

describe("getShippableItemTotal", () => {
  it("sums the totals of the lines that require shipping", () => {
    expect(
      getShippableItemTotal([
        lineOf(2000),
        lineOf(1500, true, "sp_furniture"),
        lineOf(3000, false, null),
      ] as any, DELIVERING)
    ).toBe(3500)
  })

  it("leaves out lines whose shipping is unset", () => {
    expect(
      getShippableItemTotal([
        lineOf(3000, null),
        { ...lineOf(3000), requires_shipping: undefined },
        lineOf(100),
      ] as any, DELIVERING)
    ).toBe(100)
  })

  it("is 0 for no lines, or none that ship", () => {
    expect(getShippableItemTotal(undefined, DELIVERING)).toBe(0)
    expect(getShippableItemTotal(null, DELIVERING)).toBe(0)
    expect(getShippableItemTotal([], DELIVERING)).toBe(0)
    expect(getShippableItemTotal([null, undefined], DELIVERING)).toBe(0)
    expect(getShippableItemTotal([lineOf(6000, false, null)] as any, DELIVERING)).toBe(0)
  })

  it("returns a plain number from BigNumber, raw and string totals", () => {
    const total = getShippableItemTotal([
      lineOf(new BigNumber(1000)),
      lineOf({ value: "250.5", precision: 20 }),
      lineOf("49.5"),
    ] as any, DELIVERING)

    // The pricing module only matches a number against gt/gte/lt/lte rules.
    expect(typeof total).toBe("number")
    expect(total).toBe(1300)
  })

  it("refuses a line that ships without its total, as a server error, rather than count it as 0", () => {
    // A cart read without its totals would otherwise turn free shipping off
    // without a word.
    let error: any
    try {
      getShippableItemTotal([
        lineOf(undefined, true, "sp_default", "item_lamp"),
        lineOf(undefined, false, null),
      ] as any, DELIVERING)
    } catch (e) {
      error = e
    }

    expect(error?.message).toMatch(/item_lamp has no total/)
    expect(error?.type).toBe(MedusaError.Types.UNEXPECTED_STATE)

    expect(() => getShippableItemTotal([lineOf(null)] as any, DELIVERING)).toThrow(
      /has no total/
    )
  })

  it("doesn't need the total of a line that doesn't ship", () => {
    expect(
      getShippableItemTotal([lineOf(undefined, false, null), lineOf(10)] as any, DELIVERING)
    ).toBe(10)
  })

  it("adds fractional line totals without float drift", () => {
    // 0.1 + 0.2 is 0.30000000000000004 in plain floats.
    expect(getShippableItemTotal([lineOf(0.1), lineOf(0.2)] as any, DELIVERING)).toBe(0.3)
  })

  it("counts a line the way the shipping options are chosen: one that ships with no profile counts for neither", () => {
    // No option can ship a line without a profile (the options are those of
    // the cart's profiles, and a carrier is given its profile's lines), so it
    // adds nothing toward an option's free-over threshold either.
    const unprofiled = lineOf(5000, true, null)
    const lamp = lineOf(2000)

    expect(getCartShippingProfileIds([unprofiled, lamp] as any)).toEqual([
      "sp_default",
    ])
    expect(getShippableItemTotal([unprofiled, lamp] as any, DELIVERING)).toBe(2000)
    expect(getShippableItemTotal([unprofiled] as any, DELIVERING)).toBe(0)
  })

  describe("a line whose profile is offered only for pickup (Albura C-06)", () => {
    // A workshop seat needs a pickup method, so core says it requires
    // shipping, but it is never sent: it counts toward no threshold.
    const workshop = lineOf(1900, true, "sp_workshops")
    const blanket = lineOf(3490)

    it("doesn't count toward free shipping", () => {
      expect(getShippableItemTotal([workshop, blanket] as any, DELIVERING)).toBe(3490)
    })

    it("doesn't count when it's the only line", () => {
      expect(getShippableItemTotal([workshop] as any, DELIVERING)).toBe(0)
    })

    it("doesn't need its total, as it counts for nothing", () => {
      expect(
        getShippableItemTotal([lineOf(undefined, true, "sp_workshops"), blanket] as any, DELIVERING)
      ).toBe(3490)
    })

    it("counts nothing when the store delivers no profile", () => {
      expect(getShippableItemTotal([workshop, blanket] as any, [])).toBe(0)
    })
  })

  describe("a product the store leaves out of free shipping", () => {
    // The merchant's pick on Envíos (2026-12-13): a sofa doesn't count toward
    // the amount, so free shipping looks at the rest of the cart.
    const sofa = { ...lineOf(60000), product_id: "prod_sofa" }
    const tshirt = { ...lineOf(4000), product_id: "prod_tshirt" }

    it("doesn't count toward the amount", () => {
      expect(getShippableItemTotal([sofa, tshirt] as any, DELIVERING, ["prod_sofa"])).toBe(4000)
    })

    it("counts nothing when it's the only line", () => {
      expect(getShippableItemTotal([sofa] as any, DELIVERING, ["prod_sofa"])).toBe(0)
    })

    it("is told by its variant's product when the line has no product id", () => {
      const read = { ...lineOf(60000), variant: { product: { id: "prod_sofa", shipping_profile: { id: "sp_default" } } } }
      expect(getShippableItemTotal([read, tshirt] as any, DELIVERING, ["prod_sofa"])).toBe(4000)
    })

    it("doesn't need its total, as it counts for nothing", () => {
      const untotalled = { ...lineOf(undefined), product_id: "prod_sofa" }
      expect(getShippableItemTotal([untotalled, tshirt] as any, DELIVERING, ["prod_sofa"])).toBe(4000)
    })

    it("counts every line when the store leaves nothing out", () => {
      expect(getShippableItemTotal([sofa, tshirt] as any, DELIVERING)).toBe(64000)
      expect(getShippableItemTotal([sofa, tshirt] as any, DELIVERING, [])).toBe(64000)
    })
  })
})
