import { describe, expect, it } from "vitest"

import en from "../../../../../../i18n/translations/en.json"
import es from "../../../../../../i18n/translations/es.json"
import {
  CREDIT_KINDS,
  getAdjustments,
  getCreditKind,
  getCreditsGivenBack,
  getLoyaltyCredits,
} from "../credit-kinds"

/**
 * Pagly: every credit line the loyalty plugin and the admin write has a kind
 * that names it, in English and Spanish. Adding a kind (cashback, say) means a
 * registry line and its labels; this spec fails until both are there.
 */

// What writes credit lines on orders: the loyalty plugin's cart refresh
// (`gift-card`, `store-credit`), the admin's "refund as store credit"
// (`refund`), core's refunds over what is owed and its cancellations
// (`payment_collection`), and the returns of the storefront plugin.
const REFERENCES = [
  "gift-card",
  "store-credit",
  "refund",
  "payment_collection",
  "pagly_return_taken_off",
  "pagly_return_ahead",
  "pagly_return_shipping",
  "pagly_return_covered",
  "pagly_return_kept",
  "pagly_return_by_hand",
  "pagly_order_cancelled",
]

const line = (reference: string | null, amount: number, over = {}) =>
  ({
    id: `ordcl_${reference}_${amount}`,
    reference,
    reference_id: "ref_1",
    amount,
    ...over,
  }) as any

const lookup = (translations: unknown, key: string) =>
  key
    .split(".")
    .reduce<any>((node, part) => (node ? node[part] : undefined), translations)

describe("credit kinds", () => {
  it("has one kind per credit line reference written today", () => {
    expect(CREDIT_KINDS.flatMap((kind) => kind.references)).toEqual(REFERENCES)
  })

  it.each(REFERENCES)("labels %s in English and Spanish", (reference) => {
    const kind = getCreditKind(reference)!

    expect(typeof lookup(en, kind.labelKey)).toBe("string")
    expect(typeof lookup(es, kind.labelKey)).toBe("string")
    expect(lookup(es, kind.labelKey)).not.toMatch(/cr[ée]dito/i)
  })

  it("knows nothing of other references", () => {
    expect(getCreditKind("loyalty-points")).toBeUndefined()
    expect(getCreditKind(null)).toBeUndefined()
  })

  it("names a gift card by the last four characters its line carries", () => {
    const giftCard = getCreditKind("gift-card")!

    expect(giftCard.detail?.({ metadata: { code_last4: "7KQ2" } } as any)).toBe(
      "•••• 7KQ2"
    )
    expect(giftCard.detail?.({ metadata: {} } as any)).toBeUndefined()
    expect(giftCard.detail?.({ metadata: null } as any)).toBeUndefined()
  })
})

describe("what changed an order's total besides its products", () => {
  const adjustments = (lines: any[], status = "pending") =>
    getAdjustments({ credit_lines: lines, currency_code: "uyu", status } as any)

  it("says what each line did to the total, with its sign", () => {
    expect(
      adjustments([
        line("pagly_return_covered", 1690),
        line("pagly_return_shipping", 250),
        line("pagly_return_kept", -100),
        line("pagly_return_by_hand", -300),
        line("pagly_order_cancelled", 40),
        line("payment_collection", 500),
      ])
    ).toEqual([
      { labelKey: "orders.creditLines.kinds.refundedApart", amount: -500 },
      { labelKey: "orders.creditLines.kinds.shippingRefunded", amount: -250 },
      { labelKey: "orders.creditLines.kinds.storePaid", amount: -1690 },
      { labelKey: "orders.creditLines.kinds.notRefunded", amount: 100 },
      { labelKey: "orders.creditLines.kinds.refundedByHand", amount: 300 },
      { labelKey: "orders.creditLines.kinds.cancellation", amount: -40 },
    ])
  })

  it("says nothing of a refund that a return took as its own", () => {
    expect(
      adjustments([
        line("payment_collection", 500),
        line("pagly_return_taken_off", -500),
      ])
    ).toEqual([])
    expect(
      adjustments([
        line("payment_collection", 500),
        line("pagly_return_taken_off", -200),
      ])
    ).toEqual([
      { labelKey: "orders.creditLines.kinds.refundedApart", amount: -300 },
    ])
  })

  it("puts what was given for units on their way with the rest, until it is taken back", () => {
    const ahead = line("pagly_return_ahead", 300)

    expect(adjustments([line("payment_collection", 500), ahead])).toEqual([
      { labelKey: "orders.creditLines.kinds.refundedApart", amount: -800 },
    ])
    expect(
      adjustments([ahead, line("pagly_return_taken_off", -300)])
    ).toEqual([])
    expect(
      adjustments([
        ahead,
        line("pagly_return_ahead", -300, { reference_id: "ref_1:undone" }),
      ])
    ).toEqual([])
  })

  it("says nothing of a line that was taken back", () => {
    expect(
      adjustments([
        line("pagly_return_covered", 1690),
        line("pagly_return_covered", -1690, { reference_id: "ref_1:undone" }),
      ])
    ).toEqual([])
  })

  it("adds up when one was taken back for another amount, or twice", () => {
    const covered = line("pagly_return_covered", 1690)
    const undone = (amount: number) =>
      line("pagly_return_covered", amount, { reference_id: "ref_1:undone" })

    expect(adjustments([covered, undone(-1500)])).toEqual([
      { labelKey: "orders.creditLines.kinds.storePaid", amount: -190 },
    ])
    expect(adjustments([covered, undone(-1690), undone(-1690)])).toEqual([
      { labelKey: "orders.creditLines.kinds.storePaid", amount: 1690 },
    ])
  })

  describe("refunded with a reason, whose words core writes as the line's reference", () => {
    const refunded = (
      lines: any[],
      reason: { label: string; code: string } | null
    ) => ({
      credit_lines: lines,
      currency_code: "uyu",
      status: "pending",
      payment_collections: [
        { payments: [{ refunds: [{ amount: 500, refund_reason: reason }] }] },
        { payments: null },
      ],
    }) as any
    const care = { label: "Ajuste de atención al cliente", code: "care" }
    const apart = [
      { labelKey: "orders.creditLines.kinds.refundedApart", amount: -500 },
    ]
    const other = [
      { labelKey: "orders.creditLines.kinds.other", amount: -500 },
    ]

    it("reads as one without a reason, and a return takes it as its own", () => {
      const written = line(care.label, 500, { reference_id: care.code })

      expect(getAdjustments(refunded([written], care))).toEqual(apart)
      expect(
        getAdjustments(
          refunded([written, line("pagly_return_taken_off", -500)], care)
        )
      ).toEqual([])
    })

    it("keeps the neutral name when no refund has those words any more", () => {
      const written = line(care.label, 500, { reference_id: care.code })

      expect(
        getAdjustments(refunded([written], { ...care, label: "Atención" }))
      ).toEqual(other)
      expect(getAdjustments(refunded([written], null))).toEqual(other)
    })

    it("isn't mistaken for what those words are the reference of", () => {
      const gift = { label: "gift-card", code: "gift" }
      const written = line("gift-card", 500, { reference_id: "gift" })
      const spent = line("gift-card", 300, { reference_id: "gcard_1" })
      const order = refunded([written, spent], gift)

      expect(getAdjustments(order)).toEqual(apart)
      expect(getLoyaltyCredits(order)).toEqual([spent])
    })

    it("leaves money that went back under its own name", () => {
      const order = refunded(
        [line("refund", -500, { reference_id: "care" })],
        { label: "refund", code: "care" }
      )

      expect(getAdjustments(order)).toEqual([
        { labelKey: "orders.creditLines.kinds.refund", amount: 500 },
      ])
    })
  })

  it("calls it just refunded on a canceled order", () => {
    expect(adjustments([line("payment_collection", 60)], "canceled")).toEqual([
      { labelKey: "orders.creditLines.kinds.refunded", amount: -60 },
    ])
  })

  it("gives one it doesn't know a neutral name, and leaves the gift cards and saldo that paid to their own row", () => {
    expect(
      adjustments([
        line("loyalty-points", 30),
        line(null, 20),
        line("gift-card", 500),
        line("store-credit", 200),
        line("refund", -150),
      ])
    ).toEqual([
      { labelKey: "orders.creditLines.kinds.refund", amount: 150 },
      { labelKey: "orders.creditLines.kinds.other", amount: -50 },
    ])
  })

  it("leaves out what rounding adds", () => {
    expect(adjustments([line("payment_collection", 0.004)])).toEqual([])
  })

  it.each([
    "refunded",
    "refundedApart",
    "shippingRefunded",
    "storePaid",
    "notRefunded",
    "refundedByHand",
    "cancellation",
    "other",
  ])("names %s in English and Spanish", (key) => {
    const labelKey = `orders.creditLines.kinds.${key}`

    expect(lookup(en, labelKey)).toEqual(expect.any(String))
    expect(lookup(es, labelKey)).toEqual(expect.any(String))
    expect(lookup(es, labelKey)).not.toBe(lookup(en, labelKey))
  })
})

describe("credit lines that say money went back", () => {
  it("are what went to saldo and what was given by hand", () => {
    const given = [
      line("refund", -150),
      line("pagly_return_by_hand", -300),
      line("loyalty-points", -10),
    ]

    expect(
      getCreditsGivenBack([
        ...given,
        line("pagly_return_taken_off", -500),
        line("pagly_return_ahead", -300, { reference_id: "ref_2:undone" }),
        line("pagly_return_kept", -100),
        line("pagly_return_covered", -1690),
        line("pagly_return_shipping", -250),
        line("pagly_order_cancelled", -40),
        line("gift-card", 500),
      ])
    ).toEqual(given)
  })

  it("aren't one that was taken back", () => {
    expect(
      getCreditsGivenBack([
        line("refund", -150),
        line("refund", 150, { reference_id: "ref_1:undone" }),
        line("refund", -20, { reference_id: "ref_2" }),
      ])
    ).toEqual([line("refund", -20, { reference_id: "ref_2" })])
  })

  it("are still there when what took them back was another amount, or took back only one", () => {
    const undone = (amount: number) =>
      line("refund", amount, { reference_id: "ref_1:undone" })

    expect(getCreditsGivenBack([line("refund", -150), undone(100)])).toEqual([
      line("refund", -150),
    ])
    expect(
      getCreditsGivenBack([
        line("refund", -150),
        line("refund", -150),
        undone(150),
      ])
    ).toEqual([line("refund", -150)])
  })
})
