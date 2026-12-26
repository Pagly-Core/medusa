// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import fs from "fs"
import path from "path"
import {
  createMemoryRouter,
  Outlet,
  RouterProvider,
  UIMatch,
  useLoaderData,
  useMatches,
} from "react-router-dom"
import { useEffect } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  const g = global as any
  g.__BACKEND_URL__ = "http://localhost:9000"
  g.__AUTH_TYPE__ = "session"
  g.__JWT_TOKEN_STORAGE_KEY__ = ""
  g.__BASE__ = "/"
})

// `/admin/tenants` says who is signed in; the host refuses the platform's
// pages (403) to everyone else.
const fetchHost = vi.hoisted(() => vi.fn())
vi.mock("../../../lib/client", () => ({
  sdk: { client: { fetch: fetchHost } },
}))

import { queryClient } from "../../../lib/query-client"
import { PlatformRoute, whenLoaded, whenPlatformPage } from "../platform-route"

afterEach(() => {
  cleanup()
  queryClient.clear()
  fetchHost.mockReset()
})

const signedIn = (who: {
  is_platform_admin: boolean
  active_tenant_id: string | null
}) =>
  fetchHost.mockImplementation(async (url: string) => {
    if (url === "/admin/tenants") {
      // Answered a moment later, as the host does.
      await new Promise((resolve) => setTimeout(resolve, 20))
      return { tenants: [], ...who }
    }
    throw new Error(`unexpected request ${url}`)
  })

// What the host answers for a workflow execution: 403 to a store.
const retrieveExecution = vi.fn(async (id: string) => ({ id }))

// The shell draws every matched route's breadcrumb, gate or not; a
// workflow's asks the host for the execution, as `useWorkflowExecution` does.
const Crumb = ({ id }: { id: string }) => {
  useEffect(() => {
    void retrieveExecution(id)
  }, [id])
  return <span>crumb {id}</span>
}

type CrumbHandle = { breadcrumb?: (match: UIMatch) => JSX.Element | null }

const Crumbs = () => (
  <nav>
    {useMatches().map((match) => (
      <span key={match.id}>
        {(match.handle as CrumbHandle | undefined)?.breadcrumb?.(
          match as UIMatch
        )}
      </span>
    ))}
  </nav>
)

const Detail = () => {
  const data = useLoaderData() as { id: string }
  return <p>workflow {data.id}</p>
}

/**
 * The shape the route map gives both pages: the gate above the page's own
 * route, which holds the error page, and a detail route with a loader.
 */
const open = (url: string) => {
  const router = createMemoryRouter(
    [
      {
        path: "/settings",
        element: (
          <>
            <Crumbs />
            <Outlet />
          </>
        ),
        children: [
          { index: true, element: <p>settings home</p> },
          {
            element: <PlatformRoute page="workflows" />,
            children: [
              {
                path: "workflows",
                errorElement: <p>error page</p>,
                element: <Outlet />,
                children: [
                  { path: "", element: <p>workflow list</p> },
                  {
                    path: ":id",
                    loader: whenPlatformPage("workflows", ({ params }) =>
                      retrieveExecution(params.id!)
                    ),
                    element: <Detail />,
                    handle: {
                      breadcrumb: whenLoaded((match: UIMatch) => (
                        <Crumb id={match.params.id!} />
                      )),
                    },
                  },
                ],
              },
            ],
          },
          {
            path: "regions",
            element: (
              <>
                <p>region list</p>
                <Outlet />
              </>
            ),
            children: [
              {
                element: (
                  <PlatformRoute page="regionCreate" fallback="/settings/regions" />
                ),
                children: [{ path: "create", element: <p>region form</p> }],
              },
            ],
          },
          {
            element: <PlatformRoute page="searchIndexes" />,
            children: [
              {
                path: "search",
                errorElement: <p>error page</p>,
                element: <p>search indexes</p>,
              },
            ],
          },
        ],
      },
    ],
    { initialEntries: [url] }
  )

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )

  return router
}

const endsAt = async (
  router: ReturnType<typeof createMemoryRouter>,
  pathname: string,
  shown: string
) => {
  await waitFor(() => expect(screen.getByText(shown)).toBeTruthy())
  expect(router.state.location.pathname).toBe(pathname)
  expect(screen.queryByText("error page")).toBeNull()
}

// Follow-up F-323 of Pagly-Core/medusa#161: the sidebar hides Workflows and
// Search indexes from a store's owner and staff, but typing the address still
// opened the page, which the host refuses (Workflows showed the error page).
describe("a store's owner or staff opening a platform page by its address", () => {
  it("is sent to Settings from Workflows", async () => {
    signedIn({ is_platform_admin: false, active_tenant_id: "tnt_1" })

    await endsAt(open("/settings/workflows"), "/settings", "settings home")
    expect(screen.queryByText("workflow list")).toBeNull()
  })

  it("is sent to Settings from a workflow, and the workflow is never asked for", async () => {
    signedIn({ is_platform_admin: false, active_tenant_id: "tnt_1" })
    retrieveExecution.mockClear()

    await endsAt(open("/settings/workflows/wf_1"), "/settings", "settings home")
    expect(retrieveExecution).not.toHaveBeenCalled()
    expect(screen.queryByText("crumb wf_1")).toBeNull()
  })

  it("is sent to Settings from Search indexes", async () => {
    signedIn({ is_platform_admin: false, active_tenant_id: "tnt_1" })

    await endsAt(open("/settings/search"), "/settings", "settings home")
    expect(screen.queryByText("search indexes")).toBeNull()
  })

  it("is sent to Settings when the host can't say who is signed in", async () => {
    fetchHost.mockRejectedValue(new Error("Not found"))
    retrieveExecution.mockClear()

    await endsAt(open("/settings/workflows/wf_1"), "/settings", "settings home")
    expect(retrieveExecution).not.toHaveBeenCalled()
  })
})

describe("a platform admin opening a platform page by its address", () => {
  it("stays on Workflows and a workflow, once the host has answered", async () => {
    signedIn({ is_platform_admin: true, active_tenant_id: "tnt_1" })

    await endsAt(
      open("/settings/workflows"),
      "/settings/workflows",
      "workflow list"
    )
    cleanup()
    queryClient.clear()

    retrieveExecution.mockClear()
    await endsAt(
      open("/settings/workflows/wf_1"),
      "/settings/workflows/wf_1",
      "workflow wf_1"
    )
    expect(retrieveExecution).toHaveBeenCalledWith("wf_1")
    expect(screen.getByText("crumb wf_1")).toBeTruthy()
  })

  it("stays on Search indexes with no store open", async () => {
    signedIn({ is_platform_admin: true, active_tenant_id: null })

    await endsAt(open("/settings/search"), "/settings/search", "search indexes")
  })

  // The host serves the indexes only with no store open: they are every store's.
  it("is sent to Settings from Search indexes with a store open", async () => {
    signedIn({ is_platform_admin: true, active_tenant_id: "tnt_1" })

    await endsAt(open("/settings/search"), "/settings", "settings home")
  })
})

// F-254: the host refuses a new region to anyone acting in a store, so its
// form is the platform's with no store open; anyone else stays on the list.
// The list draws at once, under the form's gate; wait for the gate to answer.
const backOnRegions = async (router: ReturnType<typeof createMemoryRouter>) => {
  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/settings/regions")
  )
  expect(screen.getByText("region list")).toBeTruthy()
  expect(screen.queryByText("region form")).toBeNull()
}

describe("opening a new region's form by its address", () => {
  it("sends a store's owner or staff back to Regions", async () => {
    signedIn({ is_platform_admin: false, active_tenant_id: "tnt_1" })

    await backOnRegions(open("/settings/regions/create"))
  })

  it("sends a platform admin with a store open back to Regions", async () => {
    signedIn({ is_platform_admin: true, active_tenant_id: "tnt_1" })

    await backOnRegions(open("/settings/regions/create"))
  })

  it("opens for a platform admin with no store open", async () => {
    signedIn({ is_platform_admin: true, active_tenant_id: null })

    await endsAt(open("/settings/regions/create"), "/settings/regions/create", "region form")
  })
})

// The host takes no change to a region, so the drawers over it send whoever
// types the address back to the region they are on.
describe("opening a region's edit by its address", () => {
  const drawer = () => {
    const router = createMemoryRouter(
      [
        {
          path: "/settings/regions",
          element: <Outlet />,
          children: [
            {
              path: ":id",
              element: (
                <>
                  <p>region page</p>
                  <Outlet />
                </>
              ),
              children: [
                {
                  element: <PlatformRoute page="regionEdit" fallback="." />,
                  children: [
                    { path: "edit", element: <p>region drawer</p> },
                    { path: "countries/add", element: <p>region drawer</p> },
                  ],
                },
              ],
            },
          ],
        },
      ],
      { initialEntries: ["/settings/regions/reg_1/countries/add"] }
    )
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    )
    return router
  }

  it.each([
    ["a store's owner or staff", false, "tnt_1"],
    ["a platform admin with a store open", true, "tnt_1"],
    ["a platform admin with no store open", true, null],
  ])("sends %s back to the region", async (_who, is_platform_admin, active_tenant_id) => {
    signedIn({ is_platform_admin, active_tenant_id })
    const router = drawer()

    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/settings/regions/reg_1")
    )
    expect(screen.getByText("region page")).toBeTruthy()
    expect(screen.queryByText("region drawer")).toBeNull()
  })
})

describe("the route map", () => {

  const map = fs.readFileSync(
    path.join(__dirname, "..", "get-route.map.tsx"),
    "utf8"
  )

  it("puts Workflows and Search indexes behind the gate", () => {
    expect(map).toMatch(
      /element: <PlatformRoute page="workflows" \/>,\s*children: \[\s*\{\s*path: "workflows",/
    )
    expect(map).toMatch(
      /element: <PlatformRoute page="searchIndexes" \/>,\s*children: \[\s*\{\s*path: "search",/
    )
  })

  it("puts a new region's form behind the gate, falling back to Regions", () => {
    expect(map).toMatch(
      /element: \(\s*<PlatformRoute page="regionCreate" fallback="\/settings\/regions" \/>\s*\),\s*children: \[\s*\{\s*path: "create",/
    )
  })

  it("puts every change to a region behind the gate, falling back to the region", () => {
    expect(map).toMatch(
      /element: <PlatformRoute page="regionEdit" fallback="\." \/>,\s*children: \[\s*\{\s*path: "edit",\s*lazy: \(\) => import\("..\/..\/routes\/regions\/region-edit"\),\s*\},\s*\{\s*path: "countries\/add",[\s\S]*?\},\s*\{\s*path: "metadata\/edit",[\s\S]*?region-metadata"\),\s*\},\s*\],\s*\},/
    )
  })

  it("asks for a workflow only when the person may open it", () => {
    expect(map).toMatch(/loader: whenPlatformPage\("workflows", loader\)/)
    expect(map).toMatch(/breadcrumb: whenLoaded\(/)
  })
})
