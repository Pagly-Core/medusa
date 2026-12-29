import { carryDiscounts, findCodesOutOfBudget } from "../keep-stopped-discounts"

type LineInput = {
  id: string
  /** Units before the change, none when the change adds the line. */
  before?: number
  now: number
  price?: number
  /** Its price after the change, when that is another. */
  priceNow?: number
  returned?: number
  off?: { code: string; amount: number; is_tax_inclusive?: boolean }[]
}

/** An order, and what a change makes of it. Totals leave out what came back. */
const orderOf = (lines: LineInput[]) => {
  const items = lines.map(
    ({ id, now, price = 1000, priceNow = price, returned = 0 }) => ({
      id,
      quantity: now,
      subtotal: priceNow * (now - returned),
      original_total: priceNow * 1.22 * (now - returned),
      detail: { return_received_quantity: returned },
    })
  )
  return {
    order: {
      items: lines
        .filter(({ before }) => before)
        .map(({ id, before = 0, price = 1000, returned = 0, off = [] }) => ({
          id,
          quantity: before,
          subtotal: price * (before - returned),
          original_total: price * 1.22 * (before - returned),
          adjustments: off.map((a) => ({ ...a, promotion_id: `p_${a.code}` })),
        })),
    } as any,
    previewedOrder: { items, shipping_methods: [] } as any,
    computeActionContext: { currency_code: "usd", items } as any,
  }
}

/**
 * GONE stopped, and the others are still on: each takes its percentage off what
 * it finds, one after the other.
 */
const carry = async (
  lines: LineInput[],
  stillOn: Record<string, number> = {},
  codes = Object.keys(stillOn)
) => {
  const { items } = await carryDiscounts({
    ...orderOf(lines),
    isStopped: ({ code }) => !!code?.startsWith("GONE"),
    promotions: Object.keys(stillOn).map((code) => ({ id: `p_${code}`, code })),
    codes,
    compute: async ({ items }) =>
      items!.flatMap((item) => {
        let left = Number(item.subtotal)
        return Object.entries(stillOn).map(([code, percentage]) => {
          const amount = (left * percentage) / 100
          left -= amount
          return { action: "addItemAdjustment", item_id: item.id, code, amount }
        })
      }) as any,
  })
  return items.map((a) => `${a.item_id} ${a.code} ${a.amount}`)
}

describe("carryDiscounts", () => {
  const off = [{ code: "GONE", amount: 600 }]

  it.each([
    ["as it was", 2, ["shirt GONE 600"]],
    ["with less units", 1, ["shirt GONE 300"]],
    ["with more units", 3, ["shirt GONE 600"]],
    ["with none", 0, []],
  ])("leaves the units bought their discount: %s", async (_, now, expected) => {
    expect(
      await carry([
        { id: "shirt", before: 2, now, off },
        { id: "mug", now: 1 },
      ])
    ).toEqual(expected)
  })

  it("leaves the discount with the units returned: totals share it out", async () => {
    const three = [{ code: "GONE", amount: 900 }]
    for (const [now, returned, amount] of [
      [3, 1, 900],
      [2, 1, 600],
      [4, 1, 900],
      [3, 3, 900],
    ]) {
      expect(
        await carry([{ id: "shirt", before: 3, now, returned, off: three }])
      ).toEqual([`shirt GONE ${amount}`])
    }
  })

  it("never takes more off a unit bought than its price", async () => {
    const two = [
      { code: "GONE", amount: 600 },
      { code: "GONE too", amount: 200 },
    ]
    const at = (now: number, priceNow: number) =>
      carry([{ id: "shirt", before: 2, now, priceNow, off: two }])

    const capped = ["shirt GONE 300", "shirt GONE too 100"]
    expect(await at(2, 200)).toEqual(capped)
    // The ones added are at their full price.
    expect(await at(4, 200)).toEqual(capped)
    expect(await at(2, 0)).toEqual([])
  })

  it("counts a discount with its tax out of the price with its tax", async () => {
    const withTax = [{ code: "GONE", amount: 1220, is_tax_inclusive: true }]
    expect(
      await carry(
        [
          { id: "shirt", before: 2, now: 2, priceNow: 500, off: withTax },
          { id: "mug", now: 1 },
        ],
        { ON: 10 }
      )
    ).toEqual(["shirt GONE 1220", "mug ON 100"])
  })

  describe("the ones still on", () => {
    // 20% off 2000, and then the 10% that is gone.
    const both = [
      { code: "ON", amount: 400 },
      { code: "GONE", amount: 160 },
    ]
    const shirts = (now: number, priceNow?: number) =>
      ({ id: "shirt", before: 2, now, priceNow, off: both } as LineInput)

    it.each([
      ["with the value it had", 20],
      ["with another value", 50],
    ])("stay as they were bought: %s", async (_, percentage) => {
      expect(
        await carry([shirts(2), { id: "mug", now: 1 }], { ON: percentage })
      ).toEqual(["shirt GONE 160", "shirt ON 400", `mug ON ${percentage * 10}`])
    })

    it("follow the units, and work on the ones added with their value of now", async () => {
      expect(await carry([shirts(1)], { ON: 50 })).toEqual([
        "shirt GONE 80",
        "shirt ON 200",
      ])
      expect(await carry([shirts(3)], { ON: 50 })).toEqual([
        "shirt GONE 160",
        "shirt ON 900",
      ])
    })

    it("never take a line below zero with the ones that stopped", async () => {
      const most = [
        { code: "ON", amount: 1000 },
        { code: "GONE", amount: 600 },
      ]
      const line = { id: "shirt", before: 2, now: 2, priceNow: 400, off: most }
      const [gone, on] = await carry([line], { ON: 90 })
      expect(gone).toEqual("shirt GONE 600")
      expect(Number(on.split(" ")[2])).toBeLessThanOrEqual(200)
    })

    it("give what was bought nothing when it wasn't bought with them", async () => {
      expect(
        await carry([shirts(2), { id: "mug", now: 1 }], { ON: 20, AUTO: 10 }, [
          "ON",
        ])
      ).toEqual(["shirt GONE 160", "shirt ON 400", "mug ON 200", "mug AUTO 80"])
    })
  })
})

describe("findCodesOutOfBudget", () => {
  const { order, previewedOrder } = orderOf([
    { id: "shirt", before: 1, now: 1, off: [{ code: "A", amount: 100 }] },
    { id: "mug", now: 1 },
  ])
  const exceeded = { action: "campaignBudgetExceeded", code: "A" }
  const gives = (item_id: string) => ({
    action: "addItemAdjustment",
    item_id,
    code: "A",
    amount: 100,
  })

  it.each([
    ["finds one that no longer reaches what was bought", [exceeded], ["A"]],
    [
      "finds it when it reaches what is added instead",
      [exceeded, gives("mug")],
      ["A"],
    ],
    [
      "leaves one that only falls short of what is added",
      [gives("shirt"), exceeded],
      [],
    ],
    ["leaves one that gives nothing for another reason", [], []],
  ])("%s", (_, actions, codes) => {
    expect([
      ...findCodesOutOfBudget(order, previewedOrder, actions as any),
    ]).toEqual(codes)
  })
})
