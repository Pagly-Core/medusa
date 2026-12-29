// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  draftOrder,
  mugItem,
  pageText,
  shirtItem,
} from "../../../__tests__/fixtures/one-version-items"
import { inSpanish } from "../../../__tests__/fixtures/i18n"
import { openActionMenu } from "../../../__tests__/fixtures/menus"
import { SummarySection } from "../summary-section"

vi.mock("../../../hooks/api/draft-orders", () => ({
  useConvertDraftOrder: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

const zones = vi.hoisted(() => ({ current: {} as Record<string, any[]> }))
vi.mock("@medusajs/dashboard/hooks", async (original) => ({
  ...(await original<object>()),
  useExtension: () => ({ getWidgets: (zone: string) => zones.current[zone] ?? [] }),
}))

afterEach(() => {
  cleanup()
  zones.current = {}
})

const renderSummary = (items: unknown[]) =>
  render(
    <MemoryRouter>
      <SummarySection order={draftOrder({ items })} />
    </MemoryRouter>
  )

describe("SummarySection", () => {
  it("names a product's one version by the product alone", () => {
    renderSummary([mugItem])

    expect(screen.getByText("Taza de cerámica hecha a mano")).toBeTruthy()
    expect(pageText()).not.toContain("Default variant")
  })

  it("keeps a real variant's title next to its product", () => {
    renderSummary([mugItem, shirtItem])

    expect(screen.getByText("Remera")).toBeTruthy()
    expect(screen.getByText("(M / Negro)")).toBeTruthy()
    expect(pageText()).not.toContain("Default variant")
  })

  it("matches the default title in any case", () => {
    renderSummary([{ ...mugItem, variant_title: "default" }])

    expect(screen.getByText("Taza de cerámica hecha a mano")).toBeTruthy()
    expect(screen.queryByText("(default)")).toBeNull()
  })
})

describe("SummarySection with other plugins' parts", () => {
  it("draws them beside its own button, each with the draft", () => {
    zones.current = {
      "draft_order.summary.actions": [
        ({ data }: any) => <button>link {data.id}</button>,
      ],
    }
    renderSummary([mugItem])

    expect(
      screen.getAllByRole("button", { name: /link|convert/i })
    ).toHaveLength(2)
    expect(
      screen.getByRole("button", { name: `link ${draftOrder({}).id}` })
    ).toBeTruthy()
  })

  it("keeps its own button when one breaks", () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    zones.current = {
      "draft_order.summary.actions": [
        () => {
          throw new Error("broken")
        },
      ],
    }
    renderSummary([mugItem])

    expect(screen.getByRole("button", { name: /convert/i })).toBeTruthy()
  })
})

describe("SummarySection of a draft whose discount was deleted", () => {
  // Its link outlives the promotion, so the store answers an empty entry for it.
  it.each([
    ["alone", [null], []],
    ["beside one that is still there", [null, { id: "promo_1", code: "VERANO" }], ["VERANO"]],
  ])("shows what it took off, %s", (_what, promotions, codes) => {
    render(
      <MemoryRouter>
        <SummarySection order={draftOrder({ promotions, discount_total: 279 })} />
      </MemoryRouter>
    )

    expect(pageText()).toContain("279")
    expect(
      screen
        .queryAllByRole("link")
        .filter((link) => link.getAttribute("href")?.startsWith("/promotions/"))
        .map((link) => link.textContent)
    ).toEqual(codes)
  })
})

describe("SummarySection in Spanish", () => {
  inSpanish()

  it("labels the summary and its totals", () => {
    renderSummary([mugItem, shirtItem])

    expect(screen.getByText("Resumen")).toBeTruthy()
    expect(screen.getByText("3 artículos")).toBeTruthy()
    for (const label of ["Subtotal", "Envío", "Descuento", "Impuesto", "Total"]) {
      expect(screen.getByText(label)).toBeTruthy()
    }
    expect(
      screen.getByRole("button", { name: "Convertir en pedido" })
    ).toBeTruthy()
  })

  it("writes the amounts as the rest of the admin does", () => {
    renderSummary([mugItem, shirtItem])

    expect(pageText().replace(/\s/g, " ")).toContain("$ 2.790,00")
    expect(pageText()).not.toContain("2,790.00")
  })

  it("counts a single item in the singular", () => {
    renderSummary([{ ...mugItem, quantity: 1 }])

    expect(screen.getByText("1 artículo")).toBeTruthy()
  })

  it("names the menu's edits", () => {
    renderSummary([mugItem])
    openActionMenu()

    expect(
      screen.getByRole("menuitem", { name: "Editar artículos" })
    ).toBeTruthy()
    expect(
      screen.getByRole("menuitem", { name: "Editar promociones" })
    ).toBeTruthy()
  })

  it("asks before converting the draft", async () => {
    renderSummary([mugItem])
    fireEvent.click(screen.getByRole("button", { name: "Convertir en pedido" }))

    expect(await screen.findByText("¿Estás seguro?")).toBeTruthy()
    expect(
      screen.getByText(
        "Vas a convertir este pedido borrador en un pedido. Esta acción no se puede deshacer."
      )
    ).toBeTruthy()
    expect(screen.getByRole("button", { name: "Continuar" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeTruthy()
  })
})
