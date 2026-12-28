// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react"
import { createContext } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { makeOrder } from "../../../__fixtures__/order"
import { OrderProgress, progressSteps } from "../order-progress"

const step = vi.hoisted(() => ({ shown: false, plugin: false }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "es" } }),
}))

// The next step decides by itself whether there is one: here, a flag.
vi.mock("../../order-next-step", () => ({
  StepEmbedded: createContext(false),
  OrderNextStep: () =>
    step.plugin ? (
      <div data-testid="plugin-step">Solicitud de cambio</div>
    ) : step.shown ? (
      <div data-testid="order-next-step" />
    ) : null,
}))

afterEach(() => {
  cleanup()
  step.shown = false
  step.plugin = false
})

const BARE = "[&:not(:has(>[data-part=next-step]:not(:empty)))]:bg-transparent"
const WITH_STEP = ":has(> [data-part=next-step]:not(:empty))"

const strip = () => {
  render(<OrderProgress order={makeOrder() as any} />)
  return document.querySelector<HTMLElement>("[data-part=order-progress]")!
}

describe("progressSteps", () => {
  const current = (over: Record<string, unknown>) =>
    progressSteps(makeOrder(over))!.find((step) => step.current)?.id

  it("waits to be prepared once paid", () => {
    expect(current({})).toBe("preparing")
  })

  it("waits for nothing once all its money went back, with nothing prepared", () => {
    expect(
      current({
        payment_status: "refunded",
        payment_collections: [{ captured_amount: 2833, refunded_amount: 2833 }],
      })
    ).toBeUndefined()
  })
})

describe("OrderProgress", () => {
  it("is a bare strip, with no card behind it, when no step waits under it", () => {
    const shown = strip()

    expect(shown.matches(WITH_STEP)).toBe(false)
    expect(shown.className).toContain(BARE)
    expect(shown.className).toContain(
      "[&:not(:has(>[data-part=next-step]:not(:empty)))]:shadow-none"
    )
  })

  it("keeps its card around the step it holds", () => {
    step.shown = true
    const shown = strip()

    // The step is the card's direct child: the rule that drops the card
    // stops applying.
    expect(shown.matches(WITH_STEP)).toBe(true)
  })

  it("keeps its card around a plugin's step or an open change, which aren't the page's own step", () => {
    step.plugin = true
    const shown = strip()

    expect(shown.matches(WITH_STEP)).toBe(true)
  })
})
