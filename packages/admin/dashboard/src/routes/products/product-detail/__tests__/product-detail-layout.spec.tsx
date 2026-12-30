// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { makeProduct } from "../__fixtures__/product"
import { ProductDetail } from "../product-detail"

vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>
  globals.__BACKEND_URL__ = "http://localhost:9000"
  globals.__AUTH_TYPE__ = "session"
  globals.__JWT_TOKEN_STORAGE_KEY__ = ""
  globals.__STOREFRONT_URL__ = ""
  globals.__BASE__ = "/"
})

const { parts } = vi.hoisted(() => ({
  parts: { current: {} as Record<string, unknown[]> },
}))

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useLoaderData: () => undefined,
  useParams: () => ({ id: "prod_1" }),
  Outlet: () => <div data-testid="outlet" />,
}))

const { current, covers } = vi.hoisted(() => ({
  current: { id: "prod_1", metadata: {} as Record<string, unknown> },
  covers: [] as unknown[],
}))

vi.mock("../../../../hooks/api/products", () => ({
  useProduct: () => ({
    product: makeProduct({ id: current.id, metadata: current.metadata }),
    isLoading: false,
    isError: false,
  }),
}))

vi.mock("../use-product-page-facts", () => ({
  useProductPageFacts: (_product: unknown, cover: unknown) => (
    covers.push(cover),
    {
      variants: [],
      currency: "uyu",
      places: 1,
      sellsFrom: [],
      sales: new Map(),
      cover: null,
      isPending: false,
    }
  ),
}))

vi.mock("../../../../providers/extension-provider", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useExtension: () => ({
    getWidgets: (zone: string) => parts.current[zone] ?? [],
    getDisplays: () => [],
    getMenu: () => [],
  }),
}))

vi.mock("../../../../components/layout-composer", () => ({
  LayoutComposer: () => <div data-testid="layout-composer" />,
  detailPageDefaultEntries: () => null,
}))

const { markerModule } = vi.hoisted(() => ({
  markerModule: (name: string, id: string) => async () => {
    const { createElement } = await import("react")
    return { [name]: () => createElement("div", { "data-testid": id }) }
  },
}))

vi.mock("../components/product-header", markerModule("ProductHeader", "header"))
vi.mock(
  "../components/product-blockers",
  markerModule("ProductBlockers", "blockers")
)
vi.mock(
  "../components/product-media-section",
  markerModule("ProductMediaSection", "photos")
)
vi.mock(
  "../components/product-variant-section",
  markerModule("ProductVariantSection", "variants")
)
vi.mock(
  "../components/product-description-section",
  markerModule("ProductDescriptionSection", "description")
)
vi.mock(
  "../components/product-where-section",
  markerModule("ProductWhereSection", "where")
)
vi.mock(
  "../components/product-organization-section",
  markerModule("ProductOrganizationSection", "organization")
)
vi.mock(
  "../components/product-shipping-section",
  markerModule("ProductShippingSection", "shipping")
)
vi.mock(
  "../components/product-search-preview",
  markerModule("ProductSearchPreview", "search")
)
vi.mock("../components/product-selling-section", async () => {
  const { createElement, useEffect } = await import("react")
  return {
    ProductSellingSection: ({
      product,
      onCoverStock,
    }: {
      product: { id: string }
      onCoverStock: (c: unknown) => void
    }) => {
      useEffect(() => {
        if (product.id === "prod_1") {
          onCoverStock({ row: "En preventa", summary: "En preventa" })
        }
      }, [product.id, onCoverStock])
      return createElement("div", { "data-testid": "selling" })
    },
  }
})

afterEach(() => {
  cleanup()
  parts.current = {}
  current.metadata = {}
})

const ids = () => screen.getAllByTestId(/.+/).map((el) => el.dataset.testid)

describe("ProductDetail", () => {
  it("shows a pack's contents where another product has its variants, and nothing its pieces decide", () => {
    parts.current["product.details.pack"] = [() => <div data-testid="pack" />]
    current.metadata = { pagly_pack: { available: 3 } }
    render(<ProductDetail />)

    expect(ids().filter((id) => ["photos", "pack", "variants", "description", "where", "organization", "shipping", "selling"].includes(id!))).toEqual([
      "photos",
      "pack",
      "description",
      "where",
      "organization",
    ])
  })

  it("shows no pack's card on any other product", () => {
    parts.current["product.details.pack"] = [() => <div data-testid="pack" />]
    render(<ProductDetail />)

    expect(ids()).toContain("variants")
    expect(ids()).not.toContain("pack")
  })

  it("lays the product out as the approved design, with no drag-and-drop layout", () => {
    parts.current["product.details.main"] = [
      () => <div data-testid="more-data" />,
    ]
    parts.current["product.details.side"] = [
      () => <div data-testid="reviews" />,
    ]
    render(<ProductDetail />)

    expect(screen.queryByTestId("layout-composer")).toBeNull()
    expect(
      ids().filter((id) =>
        [
          "header",
          "blockers",
          "photos",
          "variants",
          "description",
          "more-data",
          "search",
        ].includes(id!)
      )
    ).toEqual([
      "header",
      "blockers",
      "photos",
      "variants",
      "description",
      "more-data",
      "search",
    ])
    expect(
      ids().filter((id) =>
        ["where", "organization", "shipping", "selling", "reviews"].includes(
          id!
        )
      )
    ).toEqual(["where", "organization", "shipping", "selling", "reviews"])
  })

  it("draws the side column plain, plugin cards too, without a card per section", () => {
    parts.current["product.details.side"] = [
      () => <div data-testid="reviews" />,
    ]
    render(<ProductDetail />)

    const side = screen.getByTestId("where").closest("[data-side]")!
    expect(side.getAttribute("data-side")).toBe("plain")
    expect(side.contains(screen.getByTestId("reviews"))).toBe(true)
    expect(side.contains(screen.getByTestId("photos"))).toBe(false)
    // Only the lines between a section's rows go: a part's own first border stays.
    expect(side.className).toContain("[&>*>*+*]:!border-t-0")
    expect(side.className).not.toContain("[&>*>*]:!border-t-0")
  })

  it("spans the header and a draft's checklist over both columns", () => {
    render(<ProductDetail />)
    const grid = screen.getByTestId("photos").closest('[class*="360px"]')!
    expect(grid).toBeTruthy()
    expect(grid.contains(screen.getByTestId("header"))).toBe(false)
    expect(grid.contains(screen.getByTestId("blockers"))).toBe(false)
  })

  it("puts the side column after the main one, so a phone reads price and stock first", () => {
    render(<ProductDetail />)
    expect(ids().indexOf("description")).toBeLessThan(ids().indexOf("where"))
  })

  it("never renders the old zones at the page's ends", () => {
    parts.current["product.details.after"] = [
      () => <div data-testid="legacy" />,
    ]
    parts.current["product.details.side.after"] = [
      () => <div data-testid="legacy-side" />,
    ]
    render(<ProductDetail />)
    expect(screen.queryByTestId("legacy")).toBeNull()
    expect(screen.queryByTestId("legacy-side")).toBeNull()
  })

  it("forgets a part's stock cover when it moves to another product", () => {
    current.id = "prod_1"
    const view = render(<ProductDetail />)
    expect(covers.at(-1)).toEqual({
      row: "En preventa",
      summary: "En preventa",
    })

    current.id = "prod_2"
    view.rerender(<ProductDetail />)
    expect(covers.at(-1)).toBeNull()
    current.id = "prod_1"
  })

  it("keeps the outlet for the product's drawers", () => {
    render(<ProductDetail />)
    expect(screen.getByTestId("outlet")).toBeTruthy()
  })
})
