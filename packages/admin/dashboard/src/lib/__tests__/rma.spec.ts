import { describe, expect, it } from "vitest"

import { getReturnableQuantity } from "../rma"

const left = (detail: Record<string, number>, isClaim?: boolean) =>
  getReturnableQuantity({ detail } as any, isClaim)

/**
 * Pagly: the same number core's validation gives (return-item.ts in the order
 * module), so a form never offers what the server refuses.
 */
describe("getReturnableQuantity", () => {
  it("starts from what was sent: the greater of shipped and delivered", () => {
    expect(left({ fulfilled_quantity: 3 })).toBe(0)
    expect(left({ shipped_quantity: 2, delivered_quantity: 0 })).toBe(2)
    expect(left({ shipped_quantity: 2, delivered_quantity: 3 })).toBe(3)
  })

  it("takes a line that doesn't ship as sent once it is prepared", () => {
    const detail = { fulfilled_quantity: 2, shipped_quantity: 0 }

    expect(
      getReturnableQuantity({ detail, requires_shipping: false } as any)
    ).toBe(2)
    expect(
      getReturnableQuantity({ detail, requires_shipping: true } as any)
    ).toBe(0)
  })

  it("takes off what is on its way back, back, and damaged", () => {
    expect(
      left({
        shipped_quantity: 5,
        return_requested_quantity: 1,
        return_received_quantity: 1,
        return_dismissed_quantity: 1,
        written_off_quantity: 1,
      })
    ).toBe(2)
  })

  it("takes off what a claim wrote off, once if it also came back", () => {
    expect(left({ shipped_quantity: 3, written_off_quantity: 1 })).toBe(2)
    expect(
      left({
        shipped_quantity: 3,
        written_off_quantity: 1,
        return_received_quantity: 1,
      })
    ).toBe(2)
  })

  it("lets a claim ask back the units it writes off", () => {
    expect(left({ shipped_quantity: 3, written_off_quantity: 3 }, true)).toBe(3)
  })
})
