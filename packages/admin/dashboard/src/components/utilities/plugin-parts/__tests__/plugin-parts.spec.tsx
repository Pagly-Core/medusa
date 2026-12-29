// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { PluginParts } from "../plugin-parts"

const zones = vi.hoisted(() => ({ current: {} as Record<string, any[]> }))
vi.mock("../../../../providers/extension-provider/use-extension", () => ({
  useExtension: () => ({
    getWidgets: (zone: string) => zones.current[zone] ?? [],
  }),
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe("PluginParts", () => {
  it("draws the zone's parts in order, each with the data, and leaves out one that breaks", () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const Named = (name: string) => ({ data }: any) => (
      <i>
        {name} {data.id}
      </i>
    )
    zones.current = {
      "draft_order.summary.actions": [
        Named("first"),
        () => {
          throw new Error("broken")
        },
        Named("last"),
      ],
      "order.unpaid": [Named("another zone's")],
    }

    const { container } = render(
      <PluginParts zone="draft_order.summary.actions" data={{ id: "order_1" }} />
    )

    expect(container.textContent).toBe("first order_1last order_1")
  })

  it("draws nothing of a zone nobody fills", () => {
    zones.current = {}
    render(<PluginParts zone="order.unpaid" data={{}} />)
    expect(screen.queryByText(/./)).toBeNull()
  })
})
