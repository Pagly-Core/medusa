import { describe, expect, it } from "vitest"

import { placeCode } from "../components/variant-code-form/place-code"

describe("where a new code goes", () => {
  it.each(["7730001000015", "73513537"])(
    "is every field that had the old one, for a valid EAN (%s)",
    (code) => {
      expect(placeCode(code, ["barcode", "ean"], false)).toEqual([
        "barcode",
        "ean",
      ])
    }
  )

  it.each([
    ["one's own", "CAJA-7"],
    ["a wrong check digit", "7730001000016"],
    ["a UPC", "012345678905"],
    ["a GTIN-14", "17730001000012"],
  ])("leaves out the EAN for %s", (_what, code) => {
    expect(placeCode(code, ["barcode", "ean"], false)).toEqual(["barcode"])
  })

  it("only takes a valid UPC as the UPC", () => {
    expect(placeCode("012345678905", ["barcode", "upc"], false)).toEqual([
      "barcode",
      "upc",
    ])
    expect(placeCode("012345678906", ["barcode", "upc"], false)).toEqual([
      "barcode",
    ])
  })

  it("is the barcode when it was only the EAN and isn't one", () => {
    expect(placeCode("CAJA-7", ["ean"], true)).toEqual(["barcode"])
    expect(placeCode("CAJA-7", ["ean"], false)).toEqual(["ean"])
  })

  it("is nowhere else for an empty one or a SKU", () => {
    expect(placeCode("", ["barcode", "ean"], false)).toEqual(["barcode", "ean"])
    expect(placeCode("TAZA-01", ["sku"], true)).toEqual(["sku"])
  })
})
