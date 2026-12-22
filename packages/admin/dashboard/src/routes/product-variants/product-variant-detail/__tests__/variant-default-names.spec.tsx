// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ProductVariantDetailBreadcrumb, seo } from "../breadcrumb"
import { VariantGeneralSection } from "../components/variant-general-section"
import { VariantHeader } from "../components/variant-header"
import { VARIANT_DETAIL_FIELDS } from "../constants"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

vi.mock("../../../../hooks/api", () => ({
  useProductVariant: (
    _productId: string,
    _variantId: string,
    _query: unknown,
    options: { initialData: { variant: unknown } }
  ) => ({ variant: options.initialData.variant }),
}))

vi.mock("../../../../lib/storefront", () => ({
  useStorefrontHref: () => (path: string) => `http://localhost:8000${path}`,
}))

vi.mock("../../../../hooks/api/products", () => ({
  useDeleteVariant: () => ({ mutateAsync: vi.fn() }),
}))

vi.mock("../../../../providers/feature-flag-provider", () => ({
  useFeatureFlag: () => false,
}))

afterEach(() => {
  cleanup()
})

const keychain = {
  id: "variant_keychain",
  product_id: "prod_keychain",
  title: "Default variant",
  sku: "LLAVERO",
  product: {
    id: "prod_keychain",
    title: "Llavero de cuero",
    handle: "llavero",
    status: "published",
  },
  options: [
    {
      id: "optval_default",
      value: "Default option value",
      option: { id: "opt_default", title: "Default option" },
    },
  ],
  prices: [],
} as any

const shirt = {
  id: "variant_shirt",
  product_id: "prod_shirt",
  title: "M / Negro",
  sku: "REMERA-M-NEGRO",
  product: {
    id: "prod_shirt",
    title: "Remera",
    handle: "remera",
    status: "published",
  },
  options: [
    { id: "optval_m", value: "M", option: { id: "opt_size", title: "Talle" } },
    {
      id: "optval_black",
      value: "Negro",
      option: { id: "opt_color", title: "Color" },
    },
  ],
  prices: [],
} as any

const renderSection = (variant: any) =>
  render(
    <MemoryRouter>
      <VariantGeneralSection variant={variant} />
    </MemoryRouter>
  )

// Pagly: the variant's name is the page header's title.
const renderHeader = (variant: any) =>
  render(
    <MemoryRouter>
      <VariantHeader variant={variant} />
    </MemoryRouter>
  )

const match = (variant: any) =>
  ({
    params: { id: variant.product_id, variant_id: variant.id },
    loaderData: { variant },
  } as any)

describe("VariantHeader", () => {
  it("heads a product's one variant with the product's title", () => {
    renderHeader(keychain)

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Llavero de cuero"
    )
    expect(screen.queryByText(/Default variant/)).toBeNull()
  })

  it("keeps a variant's own title", () => {
    renderHeader(shirt)

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "M / Negro"
    )
  })
})

describe("VariantGeneralSection", () => {
  const value = (title: string) =>
    screen.getByText(title).nextElementSibling?.textContent

  it("shows the SKU and the three codes", () => {
    renderSection({
      ...shirt,
      barcode: "REM-A",
      ean: "7730001000031",
      upc: "012345678905",
    })

    expect(value("fields.sku")).toBe("REMERA-M-NEGRO")
    expect(value("fields.barcode")).toBe("REM-A")
    expect(value("fields.ean")).toBe("7730001000031")
    expect(value("fields.upc")).toBe("012345678905")
  })

  it("shows a dash for each code it doesn't have", () => {
    renderSection({ ...shirt, barcode: null, ean: "", upc: null })

    expect(value("fields.barcode")).toBe("-")
    expect(value("fields.ean")).toBe("-")
    expect(value("fields.upc")).toBe("-")
  })

  it("leaves the name to the page header", () => {
    renderSection(shirt)

    expect(screen.queryByRole("heading")).toBeNull()
  })

  it("leaves out the default option's row", () => {
    renderSection(keychain)

    expect(screen.queryByText(/Default option/)).toBeNull()
    expect(screen.getByText("LLAVERO")).toBeTruthy()
  })

  it("keeps a variant's option rows", () => {
    renderSection(shirt)

    expect(screen.getByText("Talle")).toBeTruthy()
    expect(screen.getByText("M")).toBeTruthy()
    expect(screen.getByText("Color")).toBeTruthy()
    expect(screen.getByText("Negro")).toBeTruthy()
  })
})

describe("the variant page's breadcrumb and title", () => {
  it("asks for the product's title along with the variant", () => {
    expect(VARIANT_DETAIL_FIELDS.split(",")).toContain("+product.title")
  })

  it("names a product's one variant after the product", () => {
    render(<ProductVariantDetailBreadcrumb {...match(keychain)} />)

    expect(screen.getByText("Llavero de cuero")).toBeTruthy()
    expect(screen.queryByText(/Default variant/)).toBeNull()
    expect(seo(match(keychain)).title).toBe("Llavero de cuero")
  })

  it("keeps a variant's own title", () => {
    render(<ProductVariantDetailBreadcrumb {...match(shirt)} />)

    expect(screen.getByText("M / Negro")).toBeTruthy()
    expect(seo(match(shirt)).title).toBe("M / Negro")
  })
})
