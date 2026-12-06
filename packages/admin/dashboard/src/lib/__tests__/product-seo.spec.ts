import { describe, expect, it } from "vitest"

import {
  PRODUCT_SEO_KEY,
  PRODUCT_SEO_LIMITS,
  productSearchTexts,
  productSeoMetadata,
  productSeoOf,
} from "../product-seo"

/**
 * Pagly: a product's SEO title and description. The definition lives in
 * @pagly/assistant-contract (product-seo.ts), which core can't import; this
 * is its copy, so these pin the same key, limits and rule.
 */
describe("the product SEO definition", () => {
  it("lives under the contract's metadata key, with the limits pages have", () => {
    expect(PRODUCT_SEO_KEY).toBe("seo")
    expect(PRODUCT_SEO_LIMITS).toEqual({ title: 70, description: 320 })
  })
})

describe("productSeoOf", () => {
  it("reads the texts a product's metadata holds, trimmed", () => {
    expect(
      productSeoOf({
        seo: { title: " Remera básica ", description: "La de todos los días" },
        material: "x",
      })
    ).toEqual({ title: "Remera básica", description: "La de todos los días" })
  })

  it("leaves out blanks and anything that is not text", () => {
    expect(productSeoOf({ seo: { title: "  ", description: 42 } })).toEqual({})
    expect(
      productSeoOf({ seo: { title: ["a"], description: null, other: "x" } })
    ).toEqual({})
  })

  it("reads nothing from metadata without them", () => {
    for (const metadata of [
      undefined,
      null,
      "seo",
      [],
      {},
      { seo: "Remera" },
      { seo: null },
      { seo: ["a"] },
    ]) {
      expect(productSeoOf(metadata)).toEqual({})
    }
  })
})

describe("productSeoMetadata", () => {
  it("writes the texts under the key, trimmed, without blanks", () => {
    expect(productSeoMetadata({ title: " Remera ", description: "" })).toEqual({
      seo: { title: "Remera" },
    })
    expect(
      productSeoMetadata({ title: "Remera", description: "Algodón" })
    ).toEqual({ seo: { title: "Remera", description: "Algodón" } })
  })

  it("removes the key when nothing is left, as an empty value does in a metadata update", () => {
    expect(productSeoMetadata({})).toEqual({ seo: "" })
    expect(productSeoMetadata({ title: " ", description: "\n" })).toEqual({
      seo: "",
    })
  })
})

describe("productSearchTexts", () => {
  const product = {
    title: "Remera básica",
    subtitle: "Algodón peinado",
    description:
      "<p>Remera de <strong>algodón</strong> &amp; lino.</p><p>Hecha acá.</p>",
  }

  it("takes the product's SEO texts first", () => {
    expect(
      productSearchTexts({
        ...product,
        metadata: {
          seo: {
            title: "Remera de algodón",
            description: "La de todos los días",
          },
        },
      })
    ).toEqual({
      title: "Remera de algodón",
      description: "La de todos los días",
    })
  })

  it("falls back to the name, then the subtitle", () => {
    expect(
      productSearchTexts({ ...product, metadata: { seo: { title: " " } } })
    ).toEqual({ title: "Remera básica", description: "Algodón peinado" })
  })

  it("falls back to the description as plain text when there's no subtitle", () => {
    for (const subtitle of [undefined, null, "", "  "]) {
      expect(productSearchTexts({ ...product, subtitle }).description).toBe(
        "Remera de algodón & lino. Hecha acá."
      )
    }
  })

  it("strips scripts, styles and entities from the description", () => {
    expect(
      productSearchTexts({
        title: "Taza",
        description:
          "<style>p{color:red}</style><p>Taza&nbsp;de 350&#160;ml &lt;3 &#x2014; &quot;linda&quot;</p><script>x()</script>",
      }).description
    ).toBe('Taza de 350 ml <3 — "linda"')
  })

  it("reads the accented letters and punctuation a shop's editor writes as entities", () => {
    expect(
      productSearchTexts({
        title: "Remera",
        description:
          "<p>Algod&oacute;n &amp; lana de &Ntilde;and&uacute; &iexcl;Nueva! &hellip; &constructor;</p>",
      }).description
    ).toBe("Algodón & lana de Ñandú ¡Nueva! … &constructor;")
  })

  it("keeps a word whole across inline markup, and parts words at a block's end", () => {
    expect(
      productSearchTexts({
        title: "Taza",
        description:
          "<p>Taza <strong>XL</strong>ita</p><p>Nueva<br>de 350 ml</p>",
      }).description
    ).toBe("Taza XLita Nueva de 350 ml")
  })

  it("drops a script or style left open", () => {
    expect(
      productSearchTexts({
        title: "Taza",
        description: "<p>Hola</p><style>p{color:red}",
      }).description
    ).toBe("Hola")
  })

  it("reads a control character as a space", () => {
    expect(
      productSearchTexts({
        title: "Taza",
        description: "Taza&#0;de&#x1b;350\u0007ml",
      }).description
    ).toBe("Taza de 350 ml")
  })

  it("has no description when the product says nothing", () => {
    expect(productSearchTexts({ title: "Taza" })).toEqual({
      title: "Taza",
      description: "",
    })
    expect(
      productSearchTexts({
        title: " Taza ",
        subtitle: null,
        description: "<p> </p>",
        metadata: null,
      })
    ).toEqual({ title: "Taza", description: "" })
  })
})
