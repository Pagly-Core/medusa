// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { createInstance } from "i18next"
import { ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { MemoryRouter, useLocation, useNavigationType } from "react-router-dom"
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

import en from "../../../../i18n/translations/en.json"
import es from "../../../../i18n/translations/es.json"
import { SingleColumnPage } from "../../pages/single-column-page"
import { TwoColumnPage } from "../../pages/two-column-page"
import {
  SHIPPED_FONT_WEIGHTS,
  weightsInClasses as weightsIn,
  weightsOfElement,
} from "../../../../lib/__tests__/font-weights"
import { PAGE_HEADER_CLASSES, PageHeader } from "../page-header"

/**
 * Pagly: every admin page draws its title with one header (user, 2026-12-20:
 * "We need to create a universal header with optional tabs"). The plugin has a
 * twin (`@pagly/storefront` admin, components/common/page-header.tsx) whose
 * spec holds the same golden classes as this one, so the two can't drift
 * apart without both specs changing.
 */

const GOLDEN = {
  root: "flex flex-col gap-y-4",
  row: "flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between",
  lead: "flex min-w-0 flex-auto items-center gap-x-3",
  titleRow: "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1",
  title:
    "text-ui-fg-base line-clamp-2 min-w-0 break-words font-sans text-[18px] font-medium leading-[26px]",
  subtitle: "txt-small text-ui-fg-subtle line-clamp-2 max-w-[640px]",
  facts: "txt-small text-ui-fg-subtle flex flex-wrap items-center gap-x-1.5",
  dot: "bg-ui-fg-muted size-0.5 rounded-full",
  actions: "flex flex-wrap items-center gap-2",
  tabs: "dark:bg-ui-bg-component flex w-fit max-w-full items-center gap-[3px] overflow-x-auto rounded-lg bg-[#f4f4f4] p-[3px]",
  tab: "txt-compact-small-plus flex h-[30px] shrink-0 items-center gap-x-[5px] whitespace-nowrap rounded-md px-2.5 outline-none transition-colors focus-visible:shadow-borders-focus",
  tabOn: "bg-ui-bg-base text-ui-fg-base shadow-borders-base",
  tabOff: "text-ui-fg-subtle hover:text-ui-fg-base",
  page: "flex flex-col gap-y-5",
}

/**
 * Pagly: the admin draws Medusa's own font everywhere (user, 2026-12-21:
 * "Can you keep the default medusa font everywhere instead of this new
 * font?"). The weights the dashboard ships, and the ways a weight is asked
 * for, live in lib/__tests__/font-weights.ts.
 */
const SHIPPED_WEIGHTS = SHIPPED_FONT_WEIGHTS

const Where = () => {
  const location = useLocation()
  const how = useNavigationType()
  return (
    <output data-testid="where" data-how={how}>
      {location.search}
    </output>
  )
}

const renderIn = async (ui: ReactNode, url = "/", lng = "es") => {
  const i18n = createInstance()
  await i18n.init({
    lng,
    resources: { en: { translation: en }, es: { translation: es } },
  })
  return render(
    <I18nextProvider i18n={i18n as never}>
      <MemoryRouter initialEntries={[url]}>
        {ui}
        <Where />
      </MemoryRouter>
    </I18nextProvider>
  )
}

const where = () => screen.getByTestId("where").textContent
const how = () => screen.getByTestId("where").getAttribute("data-how")

const NO_WIDGETS = { before: [], after: [] }

afterEach(() => cleanup())

describe("PageHeader", () => {
  it("keeps the classes the plugin's twin holds too", () => {
    expect(PAGE_HEADER_CLASSES).toEqual(GOLDEN)
  })

  it("draws the title as the page's only h1, in the one size and Medusa's heading font", async () => {
    await renderIn(<PageHeader title="Pedidos" />)
    const headings = screen.getAllByRole("heading", { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0].textContent).toBe("Pedidos")
    expect(headings[0].className).toContain("text-[18px]")
    expect(headings[0].className).toContain("leading-[26px]")
    // Medusa's Heading: `font-sans font-medium` (Inter at 500).
    expect(headings[0].className).toContain("font-sans")
    expect(headings[0].className).toContain("font-medium")
    expect(headings[0].className).not.toContain("font-semibold")
    expect(headings[0].className).not.toContain("font-bold")
  })

  describe("Medusa's default font (user, 2026-12-21)", () => {
    it("knows which Inter weights the dashboard ships", () => {
      expect(SHIPPED_WEIGHTS).toEqual([400, 500])
    })

    it("asks for no weight the dashboard has no Inter face for, so none is faked", () => {
      const faked = Object.entries(PAGE_HEADER_CLASSES).flatMap(
        ([part, classes]) =>
          weightsIn(classes)
            .filter((weight) => !SHIPPED_WEIGHTS.includes(weight))
            .map((weight) => `${part}: ${weight}`)
      )
      expect(faked).toEqual([])
    })

    it("names no font of its own: the family is Medusa's", () => {
      const own = Object.entries(PAGE_HEADER_CLASSES).filter(([, classes]) =>
        /(^|\s)(font-\[|font-(serif|mono)(\s|$))/.test(classes)
      )
      expect(own).toEqual([])
    })

    it("draws a whole header (back, badges, facts, subtitle, tabs) with no faked weight", async () => {
      const { container } = await renderIn(
        <PageHeader
          title="Pedido #12"
          subtitle="Una línea"
          facts={["Ayer", "Agus"]}
          badges={<span>Pagado</span>}
          back="/orders"
          tabs={{
            items: [{ value: "all", label: "Todos", count: 3 }],
            param: "tab",
          }}
        />
      )
      const header = container.querySelector("[data-page-header]")!
      const faked = [
        header,
        ...header.querySelectorAll<HTMLElement>("*"),
      ].flatMap((element) =>
        weightsOfElement(element)
          .filter((weight) => !SHIPPED_WEIGHTS.includes(weight))
          .map((weight) => `${element.tagName.toLowerCase()}: ${weight}`)
      )
      expect(faked).toEqual([])
    })
  })

  it("never cuts a long title to one line: it wraps, up to two, and the whole name stays on hover", async () => {
    const long =
      "Remera de algodón orgánico peinado manga corta cuello redondo edición limitada"
    await renderIn(
      <PageHeader title={long} actions={<button type="button">Exportar</button>} />
    )
    const heading = screen.getByRole("heading", { level: 1 })
    expect(heading.className).not.toContain("truncate")
    expect(heading.className).toContain("line-clamp-2")
    expect(heading.className).toContain("break-words")
    expect(heading.getAttribute("title")).toBe(long)
  })

  it("gives the title the room and lets the buttons drop to a line of their own", async () => {
    const { container } = await renderIn(
      <PageHeader title="Pedidos" actions={<button type="button">Exportar</button>} />
    )
    const actions = container.querySelector("[data-page-header-actions]")!
    const row = actions.parentElement!
    expect(row.className).toContain("sm:flex-wrap")
    expect(actions.className).not.toContain("shrink-0")
    const lead = row.firstElementChild!
    expect(lead.className).toContain("min-w-0")
    expect(lead.className).toContain("flex-auto")
  })

  it("puts no hover text on a title that isn't plain text", async () => {
    await renderIn(<PageHeader title={<span>#1001</span>} />)
    expect(screen.getByRole("heading", { level: 1 }).hasAttribute("title")).toBe(false)
  })

  it("draws nothing it wasn't given", async () => {
    const { container } = await renderIn(<PageHeader title="Pedidos" />)
    expect(container.querySelector("[data-page-header-subtitle]")).toBeNull()
    expect(container.querySelector("[data-page-header-facts]")).toBeNull()
    expect(container.querySelector("[data-page-header-actions]")).toBeNull()
    expect(screen.queryByRole("tablist")).toBeNull()
    expect(screen.queryByRole("link")).toBeNull()
  })

  it("puts a subtitle under the title, grey and at most two lines", async () => {
    const { container } = await renderIn(
      <PageHeader
        title="Mi equipo"
        subtitle="Tu equipo con IA. Cada agente se encarga de un área de tu tienda."
      />
    )
    const subtitle = container.querySelector("[data-page-header-subtitle]")!
    expect(subtitle.textContent).toBe(
      "Tu equipo con IA. Cada agente se encarga de un área de tu tienda."
    )
    expect(subtitle.className).toBe(GOLDEN.subtitle)
  })

  it("joins facts with a small dot and skips empty ones", async () => {
    const { container } = await renderIn(
      <PageHeader title="#1001" facts={["Ayer, 20:44", null, "AI Test"]} />
    )
    const facts = container.querySelector("[data-page-header-facts]")!
    expect(facts.textContent).toBe("Ayer, 20:44AI Test")
    expect(facts.querySelectorAll("[aria-hidden]")).toHaveLength(1)
  })

  it("draws badges right after the title", async () => {
    await renderIn(
      <PageHeader title="#1001" badges={<span data-testid="badge">Pagado</span>} />
    )
    const heading = screen.getByRole("heading", { level: 1 })
    expect(heading.nextElementSibling?.contains(screen.getByTestId("badge"))).toBe(true)
  })

  it("leads with a back link named in the merchant's language", async () => {
    await renderIn(<PageHeader title="#1001" back="/orders" />)
    const back = screen.getByRole("link", { name: es.actions.back })
    expect(back.getAttribute("href")).toBe("/orders")
  })

  it("leads with what the page gives instead, such as a photo", async () => {
    await renderIn(
      <PageHeader title="Remera" leading={<img alt="" data-testid="photo" />} />
    )
    expect(screen.getByTestId("photo")).toBeTruthy()
  })

  it("puts the … menu before the other actions, on the right", async () => {
    const { container } = await renderIn(
      <PageHeader
        title="#1001"
        menu={<button type="button">Más</button>}
        actions={<button type="button">Exportar</button>}
      />
    )
    const actions = container.querySelector("[data-page-header-actions]")!
    expect(within(actions as HTMLElement).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Más",
      "Exportar",
    ])
  })

  describe("the page's own button", () => {
    // User, 2026-12-26, on Páginas y blogs ("+ Crear página"): "Header, CTA and
    // tabs GOOD"; on Redirecciones: "CTA is white instead of blue".
    it("is blue, says what it creates after a plus, and goes last", async () => {
      const { container } = await renderIn(
        <PageHeader
          title="Clientes"
          menu={<button type="button">Más</button>}
          actions={<button type="button">Exportar</button>}
          primary={{ label: "Crear cliente", to: "/customers/create" }}
        />
      )
      const link = screen.getByRole("link", { name: "Crear cliente" })
      expect(link.getAttribute("href")).toBe("/customers/create")
      expect(link.className).toContain("bg-ui-button-inverted")
      expect(link.querySelectorAll("svg")).toHaveLength(1)
      const actions = container.querySelector("[data-page-header-actions]")!
      expect(actions.lastElementChild).toBe(link)
    })

    it("can act in place, with an icon of its own", async () => {
      const pressed: string[] = []
      await renderIn(
        <PageHeader
          title="Archivos"
          primary={{
            label: "Subir archivos",
            icon: <svg data-testid="own" />,
            onClick: () => pressed.push("upload"),
          }}
        />
      )
      const button = screen.getByRole("button", { name: "Subir archivos" })
      expect(button.querySelectorAll("svg")).toHaveLength(1)
      expect(screen.getByTestId("own")).toBeTruthy()
      fireEvent.click(button)
      expect(pressed).toEqual(["upload"])
    })

    it("is left out for someone who can't create", async () => {
      const { container } = await renderIn(
        <PageHeader title="Regiones" primary={false} />
      )
      expect(container.querySelector("[data-page-header-actions]")).toBeNull()
    })
  })

  describe("tabs that are pages", () => {
    const tabs = {
      current: "/product-tags",
      items: [
        { label: "Categorías", to: "/categories" },
        { label: "Etiquetas", to: "/product-tags" },
      ],
    }

    it("draws them under the title in the same strip as every other tab", async () => {
      await renderIn(<PageHeader title="Etiquetas" tabs={tabs} />)
      const strip = screen.getByRole("navigation", { name: "Etiquetas" })
      expect(strip.className).toBe(GOLDEN.tabs)
      const title = screen.getByRole("heading", { level: 1 })
      expect(
        title.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy()
      const [off, on] = within(strip).getAllByRole("link")
      expect(on.getAttribute("aria-current")).toBe("page")
      expect(on.className).toBe(`${GOLDEN.tab} ${GOLDEN.tabOn}`)
      expect(off.hasAttribute("aria-current")).toBe(false)
      expect(off.className).toBe(`${GOLDEN.tab} ${GOLDEN.tabOff}`)
    })

    it("are links, so each opens in a browser tab of its own", async () => {
      await renderIn(<PageHeader title="Etiquetas" tabs={tabs} />)
      expect(
        screen.getByRole("link", { name: "Categorías" }).getAttribute("href")
      ).toBe("/categories")
    })
  })

  describe("tabs", () => {
    const tabs = {
      param: "status",
      items: [
        { value: "all", label: "Todos", count: 12 },
        { value: "to_fulfill", label: "Por preparar", count: 4 },
        { value: "shipped", label: "Despachados" },
      ],
    }

    it("draws them as tabs with their counts, under the title", async () => {
      await renderIn(<PageHeader title="Pedidos" tabs={tabs} />)
      const list = screen.getByRole("tablist")
      expect(list.className).toBe(GOLDEN.tabs)
      const items = within(list).getAllByRole("tab")
      expect(items.map((tab) => tab.textContent)).toEqual(["Todos12", "Por preparar4", "Despachados"])
      expect(items[0].getAttribute("aria-selected")).toBe("true")
    })

    it("names the tab list after the page", async () => {
      await renderIn(<PageHeader title="Pedidos" tabs={tabs} />)
      expect(screen.getByRole("tablist").getAttribute("aria-label")).toBe("Pedidos")
    })

    it("keeps the chosen tab in the address and starts the list from the top", async () => {
      await renderIn(<PageHeader title="Pedidos" tabs={tabs} />, "/orders?offset=40&q=x")
      fireEvent.click(screen.getByRole("tab", { name: /Por preparar/ }))
      expect(where()).toBe("?q=x&status=to_fulfill")
      expect(screen.getByRole("tab", { name: /Por preparar/ }).getAttribute("aria-selected")).toBe("true")
    })

    it("swaps the address instead of adding a step to the browser's history", async () => {
      await renderIn(<PageHeader title="Pedidos" tabs={tabs} />, "/orders")
      fireEvent.click(screen.getByRole("tab", { name: /Por preparar/ }))
      expect(where()).toBe("?status=to_fulfill")
      expect(how()).toBe("REPLACE")
    })

    it("clears the address for the first tab", async () => {
      await renderIn(<PageHeader title="Pedidos" tabs={tabs} />, "/orders?status=shipped")
      expect(screen.getByRole("tab", { name: /Despachados/ }).getAttribute("aria-selected")).toBe("true")
      fireEvent.click(screen.getByRole("tab", { name: /Todos/ }))
      expect(where()).toBe("")
    })

    it("reads an unknown tab in an old link as the first", async () => {
      await renderIn(<PageHeader title="Pedidos" tabs={tabs} />, "/orders?status=gone")
      expect(screen.getByRole("tab", { name: /Todos/ }).getAttribute("aria-selected")).toBe("true")
    })

    it("keeps a prefixed list's own param and offset", async () => {
      await renderIn(
        <PageHeader title="Pedidos" tabs={{ ...tabs, prefix: "o" }} />,
        "/orders?o_offset=20&offset=10"
      )
      fireEvent.click(screen.getByRole("tab", { name: /Despachados/ }))
      expect(where()).toBe("?offset=10&o_status=shipped")
    })

    it("can be driven by the page instead of the address", async () => {
      const picked: string[] = []
      await renderIn(
        <PageHeader
          title="Promociones"
          tabs={{ items: tabs.items, value: "shipped", onChange: (value) => picked.push(value) }}
        />
      )
      expect(screen.getByRole("tab", { name: /Despachados/ }).getAttribute("aria-selected")).toBe("true")
      fireEvent.click(screen.getByRole("tab", { name: /Todos/ }))
      expect(picked).toEqual(["all"])
      expect(where()).toBe("")
    })
  })
})

describe("page layouts with a header", () => {
  it("puts the header first in a one-column page, 20px over the content", async () => {
    const { container } = await renderIn(
      <SingleColumnPage widgets={NO_WIDGETS} hasOutlet={false} header={<PageHeader title="Clientes" />}>
        <section data-testid="content" />
      </SingleColumnPage>
    )
    const root = container.firstElementChild!
    expect(root.className).toBe(GOLDEN.page)
    expect(root.firstElementChild?.querySelector("h1")?.textContent).toBe("Clientes")
  })

  it("puts the header over both columns of a detail page", async () => {
    const { container } = await renderIn(
      <TwoColumnPage widgets={{ ...NO_WIDGETS, sideBefore: [], sideAfter: [] }} hasOutlet={false} header={<PageHeader title="#1001" />}>
        <TwoColumnPage.Main>
          <section data-testid="main" />
        </TwoColumnPage.Main>
        <TwoColumnPage.Sidebar>
          <section data-testid="side" />
        </TwoColumnPage.Sidebar>
      </TwoColumnPage>
    )
    const root = container.firstElementChild!
    expect(root.className).toBe(GOLDEN.page)
    expect(root.firstElementChild?.querySelector("h1")?.textContent).toBe("#1001")
    expect(root.firstElementChild?.contains(screen.getByTestId("main"))).toBe(false)
  })

  it("leaves a page without a header as it was", async () => {
    const { container } = await renderIn(
      <SingleColumnPage widgets={NO_WIDGETS} hasOutlet={false}>
        <section data-testid="content" />
      </SingleColumnPage>
    )
    expect(container.firstElementChild?.className).toBe("flex flex-col gap-y-3")
  })
})
