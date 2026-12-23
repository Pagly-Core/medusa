import { describe, expect, it } from "vitest"

import { takenCode } from "../components/variant-code-form/taken-code"

/** Pagly: the backend may say the refusal in the admin's language; what it was about is read off its own words. */
describe("takenCode", () => {
  it("reads the server's own words", () => {
    expect(
      takenCode({ message: "Product variant with sku: A-1, already exists." })
    ).toBe("sku")
  })

  it("reads them when the message was put in Spanish", () => {
    expect(
      takenCode({
        message: "Otra variante ya usa el código de barras 779. Elegí otro.",
        original_message:
          "Product variant with tenant_id: tnt_1, barcode: 779, already exists.",
      })
    ).toBe("barcode")
  })

  it("is nothing for any other refusal", () => {
    expect(takenCode({ message: "Algo salió mal." })).toBeNull()
  })
})
