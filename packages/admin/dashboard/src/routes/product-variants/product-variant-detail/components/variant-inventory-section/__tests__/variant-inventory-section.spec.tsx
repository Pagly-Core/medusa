// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  Object.assign(globalThis, {
    __BASE__: "/",
    __BACKEND_URL__: "/",
    __STOREFRONT_URL__: "/",
    __AUTH_TYPE__: "session",
    __JWT_TOKEN_STORAGE_KEY__: undefined,
  })
})
vi.mock("react-i18next", () => {
  const t = (key: string) => key
  const i18n = { language: "es", dir: () => "ltr" }
  return { useTranslation: () => ({ t, i18n }), Trans: () => null, initReactI18next: { type: "3rdParty", init: () => {} } }
})
// Its entries, drawn open: Radix opens a menu on pointer events jsdom lacks.
vi.mock("../../../../../../components/common/action-menu", () => ({
  ActionMenu: ({ groups }: { groups: { actions: { label: string; to?: string }[] }[] }) => (
    <>
      {groups.flatMap((group) => group.actions).map((action) => (
        <a key={action.label} href={action.to}>
          {action.label}
        </a>
      ))}
    </>
  ),
}))

import { InventorySectionPlaceholder, VariantInventorySection } from "../variant-inventory-section"

const item = (id: string, required_quantity: number) =>
  ({ id, title: id, sku: id, required_quantity, location_levels: [] }) as never

const draw = (section: React.ReactElement) =>
  render(
    <MemoryRouter>
      <TooltipProvider>{section}</TooltipProvider>
    </MemoryRouter>
  )

Element.prototype.scroll = () => {}

/** Pagly: the variant's stock, with no way to choose the inventory items behind it. */
describe("the variant's inventory card", () => {
  afterEach(cleanup)

  it("is headed Inventory, tracked or not", () => {
    draw(<VariantInventorySection inventoryItems={[item("iitem_1", 1)]} />)
    expect(screen.getByRole("heading").textContent).toBe("fields.inventory")
    cleanup()
    draw(<InventorySectionPlaceholder />)
    expect(screen.getByRole("heading").textContent).toBe("fields.inventory")
  })

  it("links to the stock and never to choosing items", () => {
    const { container } = draw(
      <VariantInventorySection inventoryItems={[item("iitem_1", 1), item("iitem_2", 1)]} />
    )
    expect(container.querySelector('a[href="/inventory/iitem_1"]')).toBeTruthy()
    expect(container.querySelector('a[href$="manage-items"]')).toBeNull()
  })

  it("says how many units a sale takes only when it isn't one", () => {
    draw(<VariantInventorySection inventoryItems={[item("iitem_1", 1)]} />)
    expect(screen.queryByText("fields.requiredQuantity")).toBeNull()
    cleanup()
    draw(<VariantInventorySection inventoryItems={[item("iitem_1", 1), item("iitem_2", 6)]} />)
    expect(screen.getByText("fields.requiredQuantity")).toBeTruthy()
  })
})
