// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { cleanup, render, screen, within } from "@testing-library/react"
import i18n from "i18next"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { inSpanish } from "../../../__tests__/fixtures/i18n"
import List, { config, handle } from "../page"

vi.mock("@medusajs/dashboard/components", async () =>
  (await import("../../../__tests__/fixtures/dashboard")).dashboardMock()
)

const list = vi.hoisted(() => ({
  empty: false,
  over: {} as Record<string, unknown>,
  asked: undefined as Record<string, unknown> | undefined,
  customers: [] as Record<string, unknown>[],
}))

vi.mock("../../../hooks/api/draft-orders", () => ({
  useDraftOrders: (query: Record<string, unknown>) => ({
    ...((list.asked = query), {}),
    draft_orders: list.empty ? [] : [
      {
        id: "order_draft",
        display_id: 4,
        custom_display_id: "1042",
        created_at: "2026-10-20T12:00:00.000Z",
        customer: { email: "ana@ejemplo.com" },
        sales_channel: { name: "Tienda online" },
        region: { name: "Uruguay" },
        ...list.over,
      },
    ],
    count: list.empty ? 0 : 1,
    isPending: false,
    isError: false,
  }),
}))

vi.mock("../../../hooks/api/customers", () => ({
  useCustomers: () => ({ customers: list.customers }),
}))

vi.mock("../../../hooks/api/sales-channels", () => ({
  useSalesChannels: () => ({ sales_channels: [] }),
}))

vi.mock("../../../hooks/api/regions", () => ({
  useRegions: () => ({ regions: [] }),
}))

beforeAll(() => {
  // jsdom has no scrolling; the data table scrolls to the top on render.
  Element.prototype.scroll = () => {}
})

afterEach(() => {
  cleanup()
  list.empty = false
  list.over = {}
  list.customers = []
})

const renderList = (url = "/") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <TooltipProvider>
        <List />
      </TooltipProvider>
    </MemoryRouter>
  )

describe("Draft orders list in Spanish", () => {
  inSpanish()

  // User, 2026-12-26, over this page: "Old header".
  it("has the page header every other list has", () => {
    const { container } = renderList()
    const header = container.querySelector<HTMLElement>("[data-page-header]")!

    expect(
      within(header).getByRole("heading", { level: 1 }).textContent
    ).toBe("Pedidos borrador")
    const create = within(header).getByRole("link", { name: "Crear borrador" })
    expect(create.getAttribute("href")).toBe("/create")
    expect(create.className).toContain("bg-ui-button-inverted")
  })

  it("says its name and offers its button once, not again over the table", () => {
    renderList()

    expect(screen.getAllByText("Pedidos borrador")).toHaveLength(1)
    expect(screen.getAllByRole("link", { name: /^Crear/ })).toHaveLength(1)
  })

  it("shows only its empty state while there are no drafts", () => {
    list.empty = true
    renderList()

    expect(screen.getByTestId("empty-draftOrders")).toBeTruthy()
    expect(screen.queryByRole("searchbox")).toBeNull()
    expect(screen.queryByText(/resultados/)).toBeNull()
  })

  it("asks for the customer, channel and region picked, as ids", () => {
    const picked = (id: string) => encodeURIComponent(JSON.stringify([id]))
    renderList(
      `/?customer_id=${picked("cus_1")}&sales_channel_id=${picked("sc_1")}&region_id=${picked("reg_1")}`
    )

    expect(list.asked).toEqual(
      expect.objectContaining({
        customer_id: ["cus_1"],
        sales_channel_id: ["sc_1"],
        region_id: ["reg_1"],
      })
    )
  })

  it.each([
    ["email", { email: "bea@ejemplo.com", first_name: "Bea" }, "bea@ejemplo.com"],
    ["name, with no email", { email: null, first_name: "Lucía", last_name: "Sosa" }, "Lucía Sosa"],
    ["phone, with nothing else", { email: null, phone: "+59899123456" }, "+59899123456"],
  ])("names a customer picked by their %s", (_, customer, shown) => {
    list.customers = [{ id: "cus_1", ...customer }]
    renderList(
      `/?customer_id=${encodeURIComponent(JSON.stringify(["cus_1"]))}`
    )

    expect(screen.getByText(shown)).toBeTruthy()
  })

  it("takes a plain id in the address too, as a link written by hand has", () => {
    renderList("/?customer_id=cus_1")

    expect(list.asked).toEqual(
      expect.objectContaining({ customer_id: ["cus_1"] })
    )
  })

  it("names each draft by the store's own number, not the counter stores share", () => {
    renderList()

    expect(screen.getByText("#1042")).toBeTruthy()
    expect(screen.queryByText("#4")).toBeNull()
  })

  it.each([
    ["the customer's name", { customer: { first_name: "Ana", last_name: "Pérez", email: "ana@ejemplo.com" } }, "Ana Pérez"],
    ["their email, with no name", {}, "ana@ejemplo.com"],
    ["who it is for, with no customer", { customer: null, shipping_address: { first_name: "Lucía", last_name: " " } }, "Lucía"],
    ["the draft's own email", { customer: null, email: "sola@ejemplo.com" }, "sola@ejemplo.com"],
    ["a phone, with nothing else", { customer: null, shipping_address: { phone: "+59899123456" } }, "+59899123456"],
    ["nobody", { customer: null }, "-"],
  ])("says whose it is: %s", (_, over, shown) => {
    list.over = over
    renderList()

    expect(screen.getByText(shown)).toBeTruthy()
  })

  it("names the table's columns", () => {
    renderList()

    expect(screen.getByText("Pedidos borrador")).toBeTruthy()
    for (const header of [
      "Pedido",
      "Fecha",
      "Cliente",
      "Canal de venta",
      "Región",
    ]) {
      expect(screen.getByText(header)).toBeTruthy()
    }
  })

  it("shows a draft's date in Spanish", () => {
    renderList()

    expect(screen.getByText("20 oct 2026")).toBeTruthy()
  })

  it("translates the breadcrumb and the sidebar label", () => {
    expect(handle.breadcrumb()).toBe("Pedidos borrador")
    expect(
      i18n.t(config.label!, { ns: (config as any).translationNs })
    ).toBe("Borradores")
  })
})
