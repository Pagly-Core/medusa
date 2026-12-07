// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react"
import { createContext } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { makeOrder } from "../../../__fixtures__/order"
import { OrderProgress } from "../order-progress"

const step = vi.hoisted(() => ({ shown: false }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "es" } }),
}))

// The next step decides by itself whether there is one: here, a flag.
vi.mock("../../order-next-step", () => ({
  StepEmbedded: createContext(false),
  OrderNextStep: () =>
    step.shown ? <div data-testid="order-next-step" /> : null,
}))

afterEach(() => {
  cleanup()
  step.shown = false
})

const BARE = "[&:not(:has(>[data-testid=order-next-step]))]:bg-transparent"
const WITH_STEP = ":has(> [data-testid=order-next-step])"

const strip = () => {
  render(<OrderProgress order={makeOrder() as any} />)
  return document.querySelector<HTMLElement>("[data-part=order-progress]")!
}

describe("OrderProgress", () => {
  it("is a bare strip, with no card behind it, when no step waits under it", () => {
    const shown = strip()

    expect(shown.matches(WITH_STEP)).toBe(false)
    expect(shown.className).toContain(BARE)
    expect(shown.className).toContain(
      "[&:not(:has(>[data-testid=order-next-step]))]:shadow-none"
    )
  })

  it("keeps its card around the step it holds", () => {
    step.shown = true
    const shown = strip()

    // The step is the card's direct child: the rule that drops the card
    // stops applying.
    expect(shown.matches(WITH_STEP)).toBe(true)
  })
})
