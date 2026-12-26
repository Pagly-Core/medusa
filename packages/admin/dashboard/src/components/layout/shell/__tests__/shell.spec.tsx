// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react"
import { PropsWithChildren, ReactNode, useLayoutEffect } from "react"
import { RouterProvider, createMemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

/** The sidebar's state, held outside React so a spec can change it mid-render. */
let sidebarState = { desktop: true, rail: false, mobile: false }
const listeners = new Set<() => void>()
const setSidebar = (patch: Partial<typeof sidebarState>) => {
  sidebarState = { ...sidebarState, ...patch }
  listeners.forEach((listener) => listener())
}
const toggle = vi.fn()

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("../../../../providers/keybind-provider", () => ({
  KeybindProvider: ({ children }: PropsWithChildren) => <>{children}</>,
}))
vi.mock("../../../../providers/keybind-provider/hooks", () => ({
  useGlobalShortcuts: () => [],
}))
vi.mock("../../../../providers/sidebar-provider", async () => {
  const { useSyncExternalStore } = await import("react")
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  return {
    useSidebar: () => ({
      ...useSyncExternalStore(subscribe, () => sidebarState),
      toggle,
    }),
  }
})
vi.mock("../../../../hooks/use-document-title", () => ({
  DocumentTitle: () => null,
}))
vi.mock(
  "../../../../providers/customizer-host-provider/customizer-host-provider",
  () => ({
    LayoutCustomizerHostProvider: ({ children }: PropsWithChildren) => (
      <>{children}</>
    ),
    LayoutCustomizerSlot: () => null,
  })
)
vi.mock("../../notifications", () => ({ Notifications: () => null }))
vi.mock("../../../layout-composer", () => ({
  CustomizerMenu: () => <button type="button">organise</button>,
  LayoutComposer: Object.assign(() => null, { Entry: () => null }),
}))

import { SidebarCollapseButton } from "../../sidebar-collapse-button"
import { SIDEBAR_STATUS_HOOK_KEY } from "../../../../lib/sidebar-status"
import { SHELL_ASIDE_ATTRIBUTE, Shell } from "../shell"

const renderShell = (
  sidebar: ReactNode = <aside data-testid="sidebar" />,
  page: ReactNode = <div data-testid="page" />
) => {
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: <Shell>{sidebar}</Shell>,
        children: [{ index: true, element: page }],
      },
    ],
    { initialEntries: ["/"] }
  )
  return render(<RouterProvider router={router} />)
}

/** Whether a stacking context sits between this element and the body. */
const isolatedBelowBody = (element: HTMLElement) => {
  for (
    let node = element.parentElement;
    node && node !== document.body;
    node = node.parentElement
  ) {
    if (node.classList.contains("isolate")) {
      return true
    }
  }
  return false
}

/** The column that holds the top bar and the page: the sheet. */
const sheet = () => screen.getByRole("main").parentElement as HTMLElement

/** The window behind the sidebar and the sheet: the frame. */
const frame = () => screen.getByRole("main").closest(".isolate") as HTMLElement

const showSidebarButtons = () =>
  screen.queryAllByRole("button", { name: "app.nav.sidebar.show" })

/** The top bar's desktop button, reachable only while the sidebar is not whole. */
const desktopShowButton = () =>
  showSidebarButtons().find((button) => button.classList.contains("lg:flex"))

/** The column beside the page that holds the desktop sidebar. */
const column = () =>
  document.querySelector("[data-desktop-sidebar]") as HTMLElement

afterEach(() => {
  cleanup()
  sidebarState = { desktop: true, rail: false, mobile: false }
  toggle.mockReset()
})

describe("the shell", () => {
  // Drawer and modal overlays portal to the body with no z-index. Anything in
  // the shell with a z-index (the settings search's sticky header, a sticky
  // table header) would paint over them unless the shell is its own stacking
  // context.
  it("keeps the sidebars and the page under portaled overlays", () => {
    renderShell()
    for (const sidebar of screen.getAllByTestId("sidebar")) {
      expect(isolatedBelowBody(sidebar)).toBe(true)
    }
    expect(isolatedBelowBody(screen.getByTestId("page"))).toBe(true)
  })
})

/**
 * Pagly: the sidebar sits on a navy frame and the page on a sheet inset 8px
 * from the window, with a 1px edge and round corners (Figma 9501-1717). The
 * sheet keeps the page ground every page was built on.
 */
describe("the frame and the sheet", () => {
  it("paints the frame navy, in both themes", () => {
    renderShell()
    expect(frame().classList).toContain("bg-[#132439]")
    expect(frame().className).not.toMatch(/dark:bg-/)
  })

  it("draws the sidebars with the light-on-dark tokens, and the page with its own", () => {
    setSidebar({ mobile: true })
    renderShell()
    const sidebars = screen.getAllByTestId("sidebar")
    expect(sidebars).toHaveLength(2)
    for (const sidebar of sidebars) {
      expect(sidebar.closest(".dark")).toBeTruthy()
    }
    // The open sheet hides the page from roles, so it is found by its mark.
    expect(screen.getByTestId("page").closest(".dark")).toBeNull()
  })

  it("sets the top bar and the page on a sheet with the page ground, an edge and round corners on desktop", () => {
    renderShell()
    const classes = sheet().classList
    expect(classes).toContain("bg-ui-bg-subtle")
    expect(classes).toContain("lg:border")
    expect(classes).toContain("lg:border-ui-border-base")
    expect(classes).toContain("lg:rounded-[10px]")
    expect(classes).toContain("lg:my-2")
    expect(classes).toContain("lg:me-2")
  })

  it("gives the sidebar 200px and an 8px margin, with no rule beside it", () => {
    renderShell()
    // 212px less the 4px it lends the focus rings.
    expect(column().dataset.desktopSidebar).toBe("open")
    expect(column().classList).toContain("w-[212px]")
    expect(column().classList).toContain("-me-1")
    expect(column().classList).toContain("ps-2")
    expect(column().classList).not.toContain("border-e")
  })

  it.each([true, false])(
    "keeps 8px on the sheet's left with the sidebar shown: %s",
    (desktop) => {
      setSidebar({ desktop, rail: !desktop })
      renderShell()
      expect(sheet().classList).toContain("lg:ms-2")
    }
  )
})

/**
 * Pagly: collapsed, the sidebar stays as a rail of icons (Figma 9527-1357),
 * the same elements narrower, so nothing is drawn twice and it all moves
 * together. Settings has no icons, so its sidebar goes away whole.
 */
describe("the collapsed sidebar", () => {
  it("keeps the sidebar on the page as a 30px rail, 12px from its sides", () => {
    setSidebar({ desktop: false, rail: true })
    renderShell()
    expect(screen.getByTestId("sidebar")).toBeTruthy()
    expect(column().dataset.desktopSidebar).toBe("rail")
    // 12 + 30 + 4, the 4 lent to the focus rings, and the sheet's own 8.
    expect(column().classList).toContain("w-[50px]")
    expect(column().classList).toContain("ps-3")
    expect(column().classList).not.toContain("invisible")
  })

  it("is the same sidebar before and after, never another one drawn", () => {
    renderShell()
    const before = screen.getByTestId("sidebar")
    act(() => setSidebar({ desktop: false, rail: true }))
    expect(screen.getByTestId("sidebar")).toBe(before)
  })

  it("takes the design's half second to move, and none where motion is not wanted", () => {
    renderShell()
    expect(column().classList).toContain("duration-500")
    expect(column().classList).toContain("ease-in-out")
    expect(column().classList).toContain("motion-reduce:transition-none")
  })

  it("goes away whole, out of the keyboard's reach, where there is no rail", () => {
    setSidebar({ desktop: false, rail: false })
    renderShell()
    expect(column().dataset.desktopSidebar).toBe("hidden")
    expect(column().classList).toContain("w-0")
    expect(column().classList).toContain("invisible")
  })
})

/**
 * Pagly: the sidebar hides itself from a button in its own header, so the top
 * bar offers the desktop button that brings it back only while it is hidden.
 * The phone's button, which opens the sidebar as a sheet, is always there.
 */
describe("the top bar's sidebar button", () => {
  it("offers only the phone's button while the desktop sidebar is shown", () => {
    renderShell()
    const buttons = showSidebarButtons()
    expect(buttons).toHaveLength(1)
    expect(buttons[0].classList).toContain("max-lg:flex")
  })

  it("brings the desktop sidebar back while it is hidden", () => {
    setSidebar({ desktop: false })
    renderShell()
    const desktop = desktopShowButton()
    expect(desktop).toBeTruthy()
    desktop!.click()
    expect(toggle).toHaveBeenCalledWith("desktop")
  })

  // An empty wrapper is still a flex item, so the cell's gap pushed the
  // breadcrumbs 6px off the page's edge while the sidebar was shown.
  it("puts its buttons straight in the top bar's cell, with no wrapper before the breadcrumbs", () => {
    renderShell()
    const phone = showSidebarButtons()[0]
    expect(phone.parentElement?.classList).toContain("gap-x-1.5")
  })
})

/**
 * Pagly: the bell stands alone at the top bar's end (the user, 2026-12-21:
 * "Remove organise button from next to the notification bell").
 */
// Figma 9519-3743: a phone's button has an edge, and a blue dot while something behind it cannot wait.
describe("the top bar's sidebar button on a phone", () => {
  const phoneButton = () =>
    screen
      .getAllByRole("button", { name: "app.nav.sidebar.show" })
      .find((each) => each.className.includes("max-lg:flex"))!
  const status = globalThis as Record<string, unknown>

  afterEach(() => {
    delete status[SIDEBAR_STATUS_HOOK_KEY]
  })

  it("has an edge of its own, 34 points wide", () => {
    renderShell()

    expect(phoneButton().className).toContain("size-[34px]")
    expect(phoneButton().className).toContain("border-ui-border-base")
  })

  it("has the dot only while a row behind it cannot wait", () => {
    const dot = () => phoneButton().querySelector("[data-waits]")
    const counts = (tone: "urgent" | "quiet") => () => ({
      nav: { "/orders": { count: { value: 2, tone, label: "2" } } },
    })

    const { unmount } = renderShell()
    expect(dot()).toBeNull()
    unmount()

    status[SIDEBAR_STATUS_HOOK_KEY] = counts("quiet")
    const quiet = renderShell()
    expect(dot()).toBeNull()
    quiet.unmount()

    status[SIDEBAR_STATUS_HOOK_KEY] = counts("urgent")
    renderShell()
    expect(dot()).toBeTruthy()
  })
})

// A page can ask for the whole room and stand in the middle of it, and one taller than the room still scrolls.
describe("the room a page has", () => {
  it("is as tall as what the top bar leaves, and never squeezed under the page's own height", () => {
    renderShell()

    const gutter = document.querySelector("main")!.firstElementChild!
    expect(gutter.className).toContain("grow")
    expect(gutter.className).toContain("shrink-0")
  })
})

describe("the top bar's end", () => {
  it("has no button that organises the layout", () => {
    renderShell()
    expect(screen.queryByRole("button", { name: "organise" })).toBeNull()
  })

  it("is 55px high, with 20px at its sides on desktop", () => {
    renderShell()
    const bar = document.querySelector('[data-topbar-slot="center"]')
      ?.parentElement as HTMLElement
    expect(bar.classList).toContain("lg:h-[55px]")
    expect(bar.classList).toContain("lg:px-5")
  })
})

/**
 * Pagly: a page can put its own controls in the top bar, by portal: at its
 * start, where the breadcrumbs give way to them, and in its middle. Home's
 * ideas and the day's numbers stand there (the Companion App's Home, Figma
 * 9460-2128).
 */
describe("the top bar's spots for a page", () => {
  const spot = (name: string) =>
    document.querySelector(`[data-topbar-slot="${name}"]`) as HTMLElement | null

  it("has a start spot and a middle spot, empty until a page fills them", () => {
    renderShell()
    expect(spot("start")).not.toBeNull()
    expect(spot("start")?.childElementCount).toBe(0)
    expect(spot("center")).not.toBeNull()
    expect(spot("center")?.childElementCount).toBe(0)
  })

  it("takes no room while the start spot is empty, so the breadcrumbs keep their place", () => {
    renderShell()
    expect(spot("start")?.classList).toContain("empty:hidden")
    expect(spot("start")?.parentElement?.classList).toContain("gap-x-1.5")
  })

  it("hides the breadcrumbs once a page fills the start spot", () => {
    renderShell()
    const start = spot("start") as HTMLElement
    expect(start.classList).toContain("peer")
    const crumbs = start.nextElementSibling as HTMLElement
    expect(crumbs.tagName).toBe("OL")
    expect(crumbs.classList).toContain("peer-[:not(:empty)]:hidden")
  })

  it("keeps the middle spot centred between the two sides", () => {
    renderShell()
    const bar = spot("center")?.parentElement as HTMLElement
    expect(bar.classList).toContain("grid-cols-[1fr_auto_1fr]")
    expect(
      Array.from(bar.children).indexOf(spot("center") as HTMLElement)
    ).toBe(1)
  })
})

/**
 * Pagly: the button that hides the sidebar lives in the sidebar and the one
 * that brings it back in the top bar, so focus follows from one to the other
 * instead of falling to the page's body.
 */
describe("focus as the sidebar hides and comes back", () => {
  const renderWithHideButton = () =>
    renderShell(
      <aside data-testid="sidebar">
        <button type="button" data-sidebar-collapse="">
          hide
        </button>
      </aside>,
      <button type="button">page action</button>
    )

  it("moves to the top bar's button when the sidebar hides with focus in it", () => {
    renderWithHideButton()
    screen.getByRole("button", { name: "hide" }).focus()

    act(() => setSidebar({ desktop: false, rail: true }))

    expect(document.activeElement).toBe(desktopShowButton())
  })

  it("stays on a page's icon in the rail, which is still there", () => {
    renderShell(
      <aside data-testid="sidebar">
        <a href="/orders">orders</a>
      </aside>
    )
    screen.getByRole("link", { name: "orders" }).focus()

    act(() => setSidebar({ desktop: false, rail: true }))

    expect(document.activeElement).toBe(
      screen.getByRole("link", { name: "orders" })
    )
  })

  it("moves to the sidebar's hide button when the top bar's button brings it back", () => {
    setSidebar({ desktop: false })
    renderWithHideButton()
    desktopShowButton()!.focus()

    act(() => setSidebar({ desktop: true }))

    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "hide" })
    )
  })

  // The rail leaves the button out of sight, and a browser gives no focus to
  // what is not seen: asked while still a rail, focus fell to the page's body.
  it("moves to the hide button only once the sidebar is whole again", () => {
    setSidebar({ desktop: false, rail: true })
    renderWithHideButton()
    desktopShowButton()!.focus()
    let stateAtFocus: string | undefined
    screen
      .getByRole("button", { name: "hide" })
      .addEventListener("focus", () => {
        stateAtFocus = column().dataset.desktopSidebar
      })

    act(() => setSidebar({ desktop: true, rail: false }))

    expect(stateAtFocus).toBe("open")
  })

  it("stays where it is when it is elsewhere on the page", () => {
    renderWithHideButton()
    const action = screen.getByRole("button", { name: "page action" })
    action.focus()

    act(() => setSidebar({ desktop: false }))

    expect(document.activeElement).toBe(action)
  })
})

/**
 * Pagly: the phone's sheet closes with the button in the sidebar's header,
 * the same one that hides the desktop sidebar (Figma 9519-3743). In the sheet
 * it only ever closes the sheet, or a window widened while the sheet is open
 * would hide the sidebar behind it instead.
 */
describe("the hide button and the phone's sheet", () => {
  it("closes the sheet from inside it, and is the only button there to do so", () => {
    setSidebar({ mobile: true })
    renderShell(<SidebarCollapseButton />)

    const buttons = within(screen.getByRole("dialog")).getAllByRole("button")
    expect(buttons).toHaveLength(1)
    expect(buttons[0].getAttribute("aria-label")).toBe("app.nav.sidebar.hide")
    expect(buttons[0].classList).not.toContain("hidden")

    buttons[0].click()
    expect(toggle).toHaveBeenCalledTimes(1)
    expect(toggle).toHaveBeenCalledWith("mobile")
  })

  it("stands flush on the window's left edge, at full height", () => {
    setSidebar({ mobile: true })
    renderShell()
    const classes = screen.getByRole("dialog").classList
    expect(classes).toContain("inset-y-0")
    expect(classes).toContain("start-0")
    expect(classes).toContain("max-w-[316px]")
    expect(classes).toContain("bg-[#151A2E]")
  })
})

/**
 * Pagly: the room beside the page (the assistant's panel on a wide window).
 * The sheet and what stands there share one row, so the sheet's edge moves
 * with the width of what is put in it.
 */
describe("the room beside the page", () => {
  const aside = () =>
    document.querySelector(`[${SHELL_ASIDE_ATTRIBUTE}]`) as HTMLElement

  it("comes right after the sheet, in the same row, and is empty", () => {
    renderShell()
    expect(aside().previousElementSibling).toBe(sheet())
    expect(aside().parentElement).toBe(frame())
    expect(aside().childElementCount).toBe(0)
  })

  // A height or a width of its own would take room from the page with nothing
  // in it: on a phone the row is a column.
  it("is only as big as what it holds, and the sheet gives way to it", () => {
    renderShell()
    expect(aside().className).toBe("flex-none")
    expect(sheet().classList).toContain("flex-1")
    expect(sheet().classList).toContain("min-w-0")
  })

  it("is there for a page to find as it mounts", () => {
    let found: Element | null = null
    const Page = () => {
      useLayoutEffect(() => {
        found = document.querySelector(`[${SHELL_ASIDE_ATTRIBUTE}]`)
      }, [])
      return null
    }
    renderShell(undefined, <Page />)
    expect(found).toBeTruthy()
    expect(found).toBe(aside())
  })
})
