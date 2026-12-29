import { readFileSync } from "fs"
import path from "path"
import { describe, expect, it } from "vitest"

import en from "../../../i18n/translations/en.json"
import es from "../../../i18n/translations/es.json"

/**
 * Pagly: merchants manage products and their stock; the inventory item behind
 * a variant is ours (user, 2026-12-29: "Hide it, but keep the chat tools").
 * No screen creates one or picks which ones a variant takes its stock from.
 */
const SRC = path.resolve(__dirname, "../../..")
const read = (file: string) => readFileSync(path.join(SRC, file), "utf8")
const map = read("dashboard-app/routes/get-route.map.tsx")

describe("the screens that handled inventory items", () => {
  it("are on no route", () => {
    expect(map).not.toContain("routes/inventory/inventory-create")
    expect(map).not.toContain("product-variant-manage-inventory-items")
  })

  it("send their old addresses to the page they opened over", () => {
    expect(map).toMatch(/path: "create",\s*element: <Navigate to="\/inventory" replace \/>/)
    expect(map).toMatch(/path: "manage-items",\s*element: <Navigate to="\.\." replace \/>/)
  })
})

describe("the Inventory list", () => {
  it("has no button that creates an item", () => {
    expect(read("routes/inventory/inventory-list/inventory-list.tsx")).not.toMatch(/\bprimary=/)
  })

  it("offers a product when there is nothing to stock yet", () => {
    const table = read("routes/inventory/inventory-list/components/inventory-list-table.tsx")
    expect(table).toContain('to: "/products/create"')
    expect(table).toContain('t("emptyStates.products.action")')
  })
})

/** Only the unrouted screens read these; they stay for upstream's merges. */
const UNROUTED = [
  /^inventory\.create\./,
  /^products\.create\.(inventory\.|tabs\.inventory$)/,
  /^products\.variant\.inventory\.(manageItems|manageKit|inventoryKit|inventoryKitHint|validation\.itemId|toast\.itemsManageSuccess)$/,
  /^inventory\.list\.create$/,
  /^emptyStates\.inventory\.action$/,
  /^fields\.(inventoryItems|inventoryKit)$/,
]

const flat = (value: unknown, prefix = ""): [string, string][] =>
  typeof value === "string"
    ? [[prefix, value]]
    : Object.entries(value as object).flatMap(([key, inner]) =>
        flat(inner, prefix ? `${prefix}.${key}` : key)
      )

describe("the words merchants read", () => {
  it.each([
    ["en", en, /inventory (item|kit)/i],
    ["es", es, /([íi]tems?|art[íi]culos?|kits?) de inventario/i],
  ] as const)("never name an inventory item or a kit (%s)", (_, messages, concept) => {
    const named = flat(messages)
      .filter(([key]) => !UNROUTED.some((unrouted) => unrouted.test(key)))
      .filter(([, text]) => concept.test(text))
      .map(([key, text]) => `${key}: ${text}`)
    expect(named).toEqual([])
  })
})
