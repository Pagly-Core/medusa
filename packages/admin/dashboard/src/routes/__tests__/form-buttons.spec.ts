import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { describe, expect, it } from "vitest"

import en from "../../i18n/translations/en.json"
import es from "../../i18n/translations/es.json"

/**
 * Pagly: a form's button never waits, greyed out, for good data. It can
 * always be pressed, and pressing it says what is missing next to the field.
 */
const src = resolve(__dirname, "../..")
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : sources(path)
    return name.endsWith(".tsx") ? [path] : []
  })

describe("the dashboard's form buttons", () => {
  it("are never disabled by a field's error or by what was typed", () => {
    const gated = sources(src).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/disabled=\{([^}]*)\}/g)]
        .filter(([, by]) =>
          /formState\.(errors|isValid)|code\.length|canVerify|overlaps|\.trim\(\)/.test(by)
        )
        .map(([, by]) => `${relative(src, file)}: ${by}`)
    )
    expect(gated).toEqual([])
  })

  // A field that can refuse the press but had no place to say it: the button did nothing, without a word.
  it("never refuse a press in silence", () => {
    const fields = {
      "routes/reservations/reservation-create/components/reservation-create-from/reservation-create-from.tsx":
        ['name={"inventory_item_id"}', 'name={"location_id"}'],
      "routes/product-variants/product-variant-edit/components/product-edit-variant-form/product-edit-variant-form.tsx":
        ["name={`options.${option.title}`}"],
      "routes/products/product-create-variant/components/create-product-variant-form/details-tab.tsx":
        ["name={`options.${option.title}`}"],
      "routes/products/product-create-variant/components/create-product-variant-form/inventory-kit-tab.tsx":
        ["name={`inventory.${inventoryIndex}.inventory_item_id`}"],
      "routes/products/product-create/components/product-create-inventory-kit-form/components/product-create-inventory-kit-section/product-create-inventory-kit-section.tsx":
        ["name={`variants.${variantIndex}.inventory.${inventoryIndex}.inventory_item_id`}"],
      "routes/promotions/promotion-create/components/create-promotion-form/create-promotion-form.tsx":
        ['name="application_method.max_quantity"'],
      "routes/promotions/promotion-edit-details/components/edit-promotion-form/edit-promotion-details-form.tsx":
        ['name="code"'],
      "routes/orders/order-detail/components/order-activity-section/order-note-form.tsx": ['name="value"'],
      "routes/inventory/inventory-create/components/inventory-create-form/inventory-create-form.tsx":
        ['name="width"', 'name="length"', 'name="height"', 'name="weight"'],
    }
    const silent = Object.entries(fields).flatMap(([file, names]) => {
      const text = readFileSync(join(src, file), "utf8")
      return names
        .filter((name) => {
          const from = text.indexOf(name)
          return from < 0 || !text.slice(from, text.indexOf("</Form.Item>", from)).includes("<Form.ErrorMessage")
        })
        .map((name) => `${file}: ${name}`)
    })
    expect(silent).toEqual([])
  })

  it("have their words in both languages", () => {
    for (const messages of [en, es]) {
      expect(messages.login.mfa.codeIncomplete).toBeTruthy()
      expect(messages.login.mfa.recoveryCodeRequired).toBeTruthy()
      expect(messages.profile.mfa.codeIncomplete).toBeTruthy()
      expect(messages.products.import.upload.fileRequired).toBeTruthy()
      expect(messages.orders.allocateItems.error.notEnoughStock).toBeTruthy()
    }
  })
})
