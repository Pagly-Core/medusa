// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, test, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

import { useSectionTabs } from "../use-section-tabs"

/**
 * Pagly: pages that share one nav entry carry their tabs in the page header,
 * under the title (user, 2026-12-26: the bar over Categorías' title is "old
 * tabs"; Páginas y blogs' are good).
 */

afterEach(cleanup)

const Show = () => <pre>{JSON.stringify(useSectionTabs() ?? null)}</pre>

const at = (pathname: string) => {
  const { container } = render(
    <MemoryRouter initialEntries={[pathname]}>
      <Show />
    </MemoryRouter>
  )
  return JSON.parse(container.textContent!)
}

describe("the section tabs of a page", () => {
  test("are every tab of its group, in order, with its own current", () => {
    expect(at("/product-tags")).toEqual({
      current: "/product-tags",
      items: [
        { label: "categories.domain", to: "/categories" },
        { label: "productOptions.domain", to: "/product-options" },
        { label: "app.nav.tabs.types", to: "/product-types" },
        { label: "app.nav.tabs.tags", to: "/product-tags" },
      ],
    })
  })

  test("stay while a modal of the list is open", () => {
    expect(at("/categories/create").current).toBe("/categories")
  })

  test("are found under settings too", () => {
    expect(at("/settings/secret-api-keys").current).toBe(
      "/settings/secret-api-keys"
    )
  })

  test("are none outside every group", () => {
    expect(at("/collections")).toBeNull()
    expect(screen.queryByRole("navigation")).toBeNull()
  })
})
