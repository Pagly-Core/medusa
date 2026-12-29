// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react"
import { createMemoryRouter, RouteObject, RouterProvider } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  Object.assign(globalThis, {
    __BASE__: "/",
    __BACKEND_URL__: "/",
    __STOREFRONT_URL__: "/",
    __AUTH_TYPE__: "session",
    __JWT_TOKEN_STORAGE_KEY__: undefined,
  })
})

import { getRouteMap } from "../get-route.map"

/** The real map's paths and redirects, without the pages. */
const bare = (routes: RouteObject[]): RouteObject[] =>
  routes.map(({ path, index, element, children }) => {
    const redirects = (element as { props?: { to?: string } } | undefined)?.props?.to
    return {
      path,
      index,
      element: redirects ? element : undefined,
      children: children ? bare(children) : undefined,
    } as RouteObject
  })

const land = async (from: string, to: string) => {
  const router = createMemoryRouter(bare(getRouteMap({ settingsRoutes: [], coreRoutes: [] })), {
    initialEntries: [from],
  })
  render(<RouterProvider router={router} />)
  await waitFor(() => expect(router.state.location.pathname).toBe(to))
}

/** Pagly: bookmarks to the screens that handled inventory items. */
describe("old links to inventory items' screens", () => {
  afterEach(cleanup)

  it("open the list instead of an item called create", () => land("/inventory/create", "/inventory"))

  it("open the variant instead of its items", () =>
    land("/products/prod_1/variants/variant_1/manage-items", "/products/prod_1/variants/variant_1"))
})
