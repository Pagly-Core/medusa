import {
  canPromotionsCombine,
  getPromotionCombination,
  getSelectableCombinationKinds,
  pickBestCombination,
  PromotionCombinationKind,
} from "../combinations"
import { MathBN } from "../../totals/math"

const says = (
  kind: PromotionCombinationKind,
  ...combines_with: PromotionCombinationKind[]
) => ({ kind, combines_with })

const percent = (
  value: string,
  rate: number,
  combination: ReturnType<typeof says>
) => ({
  value,
  combination,
  discount: (remaining: any) => MathBN.mult(remaining, rate / 100),
})

describe("getPromotionCombination", () => {
  it.each([
    [{ type: "standard", is_automatic: false }, "code"],
    [{ type: "standard", is_automatic: true }, "automatic"],
    [{ type: "buyget", is_automatic: false }, "code"],
    [{ type: "bank", is_automatic: true }, "bank"],
    [{ type: "offer", metadata: { combination_kind: "volume" } }, "volume"],
    [{ type: "offer", metadata: { combination_kind: "bundle" } }, "bundle"],
    [
      {
        type: "standard",
        is_automatic: false,
        application_method: { target_type: "shipping_methods" },
      },
      "shipping",
    ],
  ])("reads the kind of %j", (promotion, kind) => {
    expect(getPromotionCombination(promotion).kind).toEqual(kind)
  })

  it("combines only with free shipping until the merchant chooses", () => {
    expect(
      getPromotionCombination({ type: "standard" }).combines_with
    ).toEqual(["shipping"])
  })

  it("starts free shipping combining with every discount", () => {
    expect(
      getPromotionCombination({
        type: "standard",
        application_method: { target_type: "shipping_methods" },
      }).combines_with
    ).toEqual(["code", "automatic", "volume", "bundle", "bank"])
  })

  it("keeps an empty choice, and drops what it can't combine with", () => {
    expect(
      getPromotionCombination({
        type: "standard",
        metadata: { combines_with: [] },
      }).combines_with
    ).toEqual([])
    expect(
      getPromotionCombination({
        type: "bank",
        metadata: { combines_with: ["bank", "code", "nonsense"] },
      }).combines_with
    ).toEqual(["code"])
  })
})

describe("getSelectableCombinationKinds", () => {
  it.each([
    ["code", ["code", "automatic", "volume", "bundle", "bank", "shipping"]],
    ["volume", ["code", "automatic", "bank", "shipping"]],
    ["bundle", ["code", "automatic", "bank", "shipping"]],
    ["bank", ["code", "automatic", "volume", "bundle", "shipping"]],
    ["shipping", ["code", "automatic", "volume", "bundle", "bank"]],
  ] as const)("offers %s only what can meet it", (kind, kinds) => {
    expect(getSelectableCombinationKinds(kind)).toEqual(kinds)
  })
})

describe("canPromotionsCombine", () => {
  it("needs both to allow it", () => {
    const code = says("code", "bank")
    expect(canPromotionsCombine(code, says("bank", "code"))).toBe(true)
    expect(canPromotionsCombine(code, says("bank"))).toBe(false)
    expect(canPromotionsCombine(says("bank"), code)).toBe(false)
  })
})

describe("pickBestCombination", () => {
  it("gives the biggest one when they don't combine", () => {
    const best = pickBestCombination(
      [percent("ten", 10, says("code")), percent("fifteen", 15, says("bank"))],
      1000
    )
    expect(best.values).toEqual(["fifteen"])
    expect(Number(best.discount)).toEqual(150)
  })

  it("gives two that combine over a bigger one that doesn't", () => {
    const best = pickBestCombination(
      [
        percent("alone", 25, says("automatic")),
        percent("bank", 15, says("bank", "volume")),
        percent("volume", 15, says("volume", "bank")),
      ],
      1000
    )
    expect(best.values).toEqual(["bank", "volume"])
    expect(Number(best.discount)).toEqual(277.5)
  })

  it("never joins three when two of them don't allow each other", () => {
    const best = pickBestCombination(
      [
        percent("code", 10, says("code", "bank", "volume")),
        percent("bank", 15, says("bank", "code")),
        percent("volume", 20, says("volume", "code")),
      ],
      1000
    )
    expect(best.values).toEqual(["code", "volume"])
  })

  it("keeps the first of two that take off the same", () => {
    expect(
      pickBestCombination(
        [percent("a", 10, says("code")), percent("b", 10, says("code"))],
        1000
      ).values
    ).toEqual(["a"])
  })

  it("leaves out one that takes nothing off", () => {
    expect(
      pickBestCombination([percent("none", 0, says("code"))], 1000).values
    ).toEqual([])
  })
})
