// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../../../../lib/client", () => ({ sdk: { admin: { inventoryItem: { list: vi.fn() } } } }))

import { sdk } from "../../../../lib/client"
import { loadStockEditorItems, readStockEditor, stockEditorPath } from "../stock-editor-items"

const STORE = Array.from({ length: 230 }, (_, index) => ({ id: `iitem_${index + 1}` }))
const list = vi.mocked(sdk.admin.inventoryItem.list)
const ids = (items: { id: string }[]) => items.map((item) => item.id)

/** Pagly: the stock editor opened from Inventario's selection shows every item ticked (F-504). */
describe("the items the stock editor opens with", () => {
  beforeEach(() => {
    sessionStorage.clear()
    list.mockReset()
    list.mockImplementation((async (query: { id?: string[]; limit?: number; offset?: number }) => {
      const found = query.id ? STORE.filter((item) => query.id!.includes(item.id)) : STORE
      const offset = query.offset ?? 0
      return { inventory_items: found.slice(offset, offset + (query.limit ?? 20)), count: found.length }
    }) as never)
  })

  it("are all of the ones ticked, past the first 20, in the order they were ticked", async () => {
    const ticked = ids(STORE.slice(0, 130)).reverse()

    expect(ids(await loadStockEditorItems({ resource: "inventory_item", ids: ticked }))).toEqual(ticked)
  })

  it("are every item of the filter but the ones unticked", async () => {
    const items = await loadStockEditorItems({ resource: "inventory_item", filter: { q: "luz" }, except: ["iitem_1", "iitem_230"] })

    expect(items).toHaveLength(228)
    expect(list.mock.calls.every(([query]) => query?.q === "luz")).toBe(true)
  })

  it("travel by a key, never as thousands of ids in the address, and survive a reload", () => {
    const selection = { resource: "inventory_item" as const, ids: ids(STORE) }
    const path = stockEditorPath(selection)

    expect(path.length).toBeLessThan(80)
    expect(readStockEditor(new URLSearchParams(path.split("?")[1]))).toEqual(selection)
  })

  it("leave the list's own filter in the address, so the list under the editor stays as it was", () => {
    const selection = { resource: "inventory_item" as const, ids: ["iitem_1"] }
    const params = new URLSearchParams(stockEditorPath(selection, new URLSearchParams("q=luz&s=old")).split("?")[1])

    expect(params.get("q")).toBe("luz")
    expect(params.getAll("s")).toHaveLength(1)
    expect(readStockEditor(params)).toEqual(selection)
  })

  it("still open from a link with ids", () => {
    expect(readStockEditor(new URLSearchParams("inventory_item_ids=a,b"))).toEqual({ resource: "inventory_item", ids: ["a", "b"] })
    expect(readStockEditor(new URLSearchParams(""))).toBeUndefined()
    // The tab that kept them is gone.
    expect(readStockEditor(new URLSearchParams("s=gone"))).toBeNull()
  })
})
