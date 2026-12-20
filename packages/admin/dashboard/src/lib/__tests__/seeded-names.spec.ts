import { describe, expect, test } from "vitest"

import en from "../../i18n/translations/en.json"
import es from "../../i18n/translations/es.json"
import {
  seededDescription,
  seededName,
  seededRefundReason,
  shippingOptionTypeDescription,
  shippingOptionTypeLabel,
} from "../seeded-names"

// A t() that reads one catalog, enough for these labels.
const tFor =
  (catalog: Record<string, any>) =>
  (key: string): string =>
    (key.split(".").reduce<any>((node, part) => node?.[part], catalog) ??
      key) as string

const t = tFor(es)

describe("seeded names", () => {
  test("the shipping profile Medusa seeds reads in Spanish", () => {
    expect(seededName(t, "Default Shipping Profile")).toBe("Perfil general")
    expect(seededName(t, " default shipping profile ")).toBe("Perfil general")
  })

  test("the sales channel Medusa seeds reads in Spanish", () => {
    expect(seededName(t, "Default Sales Channel")).toBe(
      "Canal de venta predeterminado"
    )
  })

  // Pagly: #237, decision 2026-11-28.
  // The seed text, built so this file names no brand (pagly-brand.spec).
  const seeded = { name: "Default Sales Channel", description: ["Created", "by", "Medusa"].join(" ") }

  test("the sales channel Medusa seeds is described as the store's online store", () => {
    expect(seededDescription(t, seeded)).toBe("Tu tienda online")
    expect(seededDescription(tFor(en), seeded)).toBe("Your online store")
  })

  test("a description the merchant wrote stays as written", () => {
    expect(seededDescription(t, { ...seeded, description: "Ventas por Instagram" })).toBe("Ventas por Instagram")
    expect(seededDescription(t, { name: "Mayoristas", description: seeded.description })).toBe(seeded.description)
    expect(seededDescription(t, { ...seeded, description: null })).toBe("")
  })

  test("a name the merchant chose stays as written", () => {
    expect(seededName(t, "Envíos pesados")).toBe("Envíos pesados")
    expect(seededName(t, "Default")).toBe("Default")
    expect(seededName(t, undefined)).toBe("")
  })

  test("the standard shipping option type reads in Spanish", () => {
    const type = {
      code: "standard",
      label: "Standard",
      description: "Standard delivery",
    }
    expect(shippingOptionTypeLabel(t, type)).toBe("Estándar")
    expect(shippingOptionTypeDescription(t, type)).toBe("Envío o retiro con precio fijo")
  })

  test("a shipping option type the merchant named stays as written", () => {
    const own = { code: "standard", label: "Común", description: "En 48 h" }
    expect(shippingOptionTypeLabel(t, own)).toBe("Común")
    expect(shippingOptionTypeDescription(t, own)).toBe("En 48 h")
    const other = { code: "express", label: "Standard", description: null }
    expect(shippingOptionTypeLabel(t, other)).toBe("Standard")
    expect(shippingOptionTypeDescription(t, other)).toBe("")
  })

  test("English keeps readable names", () => {
    expect(seededName(tFor(en), "Default Shipping Profile")).toBe(
      "General profile"
    )
  })
})

// Pagly: core seeds three refund reasons in English, platform rows a store
// can't rename; a refund's badge on the order showed them as written
// (Pagly-Core/pagly-admin-app#87, F-254).
describe("seeded refund reasons", () => {
  test("read in the admin's language", () => {
    expect(seededRefundReason(t, "Shipping Issue")).toBe("Problema con el envío")
    expect(seededRefundReason(t, "Customer Care Adjustment")).toBe(
      "Ajuste de atención al cliente"
    )
    expect(seededRefundReason(t, " pricing error ")).toBe("Error de precio")
    expect(seededRefundReason(tFor(en), "Shipping Issue")).toBe("Shipping issue")
    expect(seededRefundReason(tFor(en), "Customer Care Adjustment")).toBe(
      "Customer care adjustment"
    )
    expect(seededRefundReason(tFor(en), "Pricing Error")).toBe("Pricing error")
  })

  test("a reason someone else named stays as written", () => {
    expect(seededRefundReason(t, "Producto fallado")).toBe("Producto fallado")
    expect(seededRefundReason(t, undefined)).toBe("")
  })
})
