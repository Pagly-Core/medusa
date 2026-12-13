// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { PluginActivityTitle } from "../plugin-activity-title"

/**
 * Pagly: a plugin's title in an order's Actividad is the plugin's code. One
 * that throws leaves its line out; the order page stays.
 */
afterEach(() => vi.restoreAllMocks())

describe("a plugin's title in Actividad", () => {
  it("draws what the plugin draws", () => {
    render(<PluginActivityTitle Title={({ next }) => <span>{`a ${String(next)}`}</span>} previous="x" next="y" />)
    expect(screen.getByText("a y")).toBeTruthy()
  })

  it("draws nothing, and keeps the page, when the plugin's title throws", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    const Broken = () => {
      throw new Error("broken")
    }
    const { container } = render(
      <div>
        <span>pedido</span>
        <PluginActivityTitle Title={Broken} previous={null} next={null} />
      </div>
    )
    expect(screen.getByText("pedido")).toBeTruthy()
    expect(container.textContent).toBe("pedido")
  })
})
