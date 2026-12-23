// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react"
import { PropsWithChildren } from "react"
import { MemoryRouter, useNavigate } from "react-router-dom"
import { afterEach, describe, expect, it } from "vitest"

import { SidebarProvider } from "../sidebar-provider"
import { useSidebar } from "../use-sidebar"

const at = (path: string) =>
  renderHook(() => ({ sidebar: useSidebar(), navigate: useNavigate() }), {
    wrapper: ({ children }: PropsWithChildren) => (
      <MemoryRouter initialEntries={[path]}>
        <SidebarProvider>{children}</SidebarProvider>
      </MemoryRouter>
    ),
  })

afterEach(() => {
  cleanup()
  localStorage.clear()
})

/**
 * Pagly: the main sidebar collapses to a rail of icons and stays as the
 * merchant left it. The settings sidebar is a list of names with no icons,
 * so it has no rail: it opens whole each time and hides whole.
 */
describe("the sidebar's state", () => {
  it("starts open, and collapses to the rail", () => {
    const { result } = at("/orders")
    expect(result.current.sidebar).toMatchObject({ desktop: true, rail: false })

    act(() => result.current.sidebar.toggle("desktop"))
    expect(result.current.sidebar).toMatchObject({ desktop: false, rail: true })
  })

  it("is as it was left when the admin is loaded again", () => {
    const first = at("/orders")
    act(() => first.result.current.sidebar.toggle("desktop"))
    first.unmount()

    const again = at("/orders")
    expect(again.result.current.sidebar.rail).toBe(true)
    act(() => again.result.current.sidebar.toggle("desktop"))
    again.unmount()

    expect(at("/orders").result.current.sidebar.desktop).toBe(true)
  })

  it("opens the settings' own pages from the rail, and has no rail there", () => {
    const { result } = at("/orders")
    act(() => result.current.sidebar.toggle("desktop"))
    act(() => result.current.navigate("/settings/store"))
    expect(result.current.sidebar).toMatchObject({ desktop: true, rail: false })

    act(() => result.current.sidebar.toggle("desktop"))
    expect(result.current.sidebar).toMatchObject({
      desktop: false,
      rail: false,
    })

    act(() => result.current.navigate("/orders"))
    expect(result.current.sidebar.rail).toBe(true)

    // Back in the settings, their pages are there again.
    act(() => result.current.navigate("/settings"))
    expect(result.current.sidebar.desktop).toBe(true)
  })
})
