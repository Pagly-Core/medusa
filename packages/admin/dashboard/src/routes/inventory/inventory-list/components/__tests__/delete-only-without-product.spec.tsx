// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const asked = vi.hoisted(() => vi.fn((_: { fields?: string }) => ({ inventory_items: [], count: 0 })))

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
  return { useTranslation: () => ({ t }), Trans: () => null, initReactI18next: { type: "3rdParty", init: () => {} } }
})
vi.mock("../../../../../hooks/api/inventory", () => ({
  useDeleteInventoryItem: () => ({ mutateAsync: vi.fn() }),
  useInventoryItems: asked,
}))
vi.mock("../../../../../components/common/action-menu", () => ({
  ActionMenu: ({ groups }: { groups: { actions: { label: string }[] }[] }) => (
    <>
      {groups.flatMap((group) => group.actions).map((action) => (
        <p key={action.label}>{action.label}</p>
      ))}
    </>
  ),
}))

import { InventoryActions } from "../inventory-actions"
import { createInventoryTableAdapter } from "../inventory-table-adapter"

const draw = (variants?: object[]) =>
  render(<InventoryActions item={{ id: "iitem_1", variants } as never} />)

/** Pagly: deleting stock a product sells would leave the product without any. */
describe("deleting stock from its row", () => {
  afterEach(cleanup)

  it("is offered when no product sells it", () => {
    draw([])
    expect(screen.getByText("actions.delete")).toBeTruthy()
  })

  it.each([1, 2])("is not when %i variants sell it, which can still be edited", (count) => {
    draw(Array.from({ length: count }, (_, i) => ({ id: `variant_${i}` })))
    expect(screen.getByText("actions.edit")).toBeTruthy()
    expect(screen.queryByText("actions.delete")).toBeNull()
  })

  it("is decided on the variants the configurable table asks for too", () => {
    const adapter = createInventoryTableAdapter({ t: ((key: string) => key) as never, navigate: vi.fn() })
    adapter.useData("id,sku", {})
    expect(asked.mock.calls.at(-1)![0].fields).toBe("id,sku,variants.id")
  })
})
