// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { makeStore } from "../../__fixtures__/store"
import { StoreDetail } from "../store-detail"

vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>
  globals.__BACKEND_URL__ = "http://localhost:9000"
  globals.__AUTH_TYPE__ = "session"
  globals.__JWT_TOKEN_STORAGE_KEY__ = ""
  globals.__STOREFRONT_URL__ = ""
  globals.__BASE__ = "/"
})

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useLoaderData: () => undefined,
  Outlet: () => <div data-testid="outlet" />,
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "es" } }),
}))

vi.mock("../../../../hooks/api/store", () => ({
  useStore: () => ({ store: makeStore(), isPending: false, isError: false }),
}))

const flags = vi.hoisted(() => ({ translation: false }))
vi.mock("../../../../providers/feature-flag-provider", () => ({
  useFeatureFlag: (flag: "translation") => flags[flag],
}))

const parts = vi.hoisted(() => ({
  current: {} as Record<string, unknown[]>,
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

vi.mock(
  "../components/store-general-section",
  markerModule("StoreGeneralSection", "general")
)
vi.mock(
  "../components/store-currency-section",
  markerModule("StoreCurrencySection", "currencies")
)
vi.mock(
  "../components/store-locale-section",
  markerModule("StoreLocaleSection", "locales")
)
vi.mock(
  "../../../../components/common/metadata-section",
  markerModule("MetadataSection", "metadata")
)

afterEach(() => {
  cleanup()
  parts.current = {}
  flags.translation = false
})

const order = (ids: string[]) => {
  const all = screen.getAllByTestId(/.+/).map((el) => el.dataset.testid)
  return all.filter((id) => ids.includes(id!))
}

describe("StoreDetail", () => {
  it("lays the store out as the Figma frame, with no drag-and-drop layout", () => {
    render(<StoreDetail />)

    expect(screen.queryByTestId("layout-composer")).toBeNull()
    expect(order(["general", "currencies", "metadata"])).toEqual([
      "general",
      "currencies",
      "metadata",
    ])
  })

  it("puts the plugin cards placed in store.details.main between Monedas and Metadatos, with the store", () => {
    const Contact = ({ data }: { data: { id: string } }) => (
      <div data-testid="contact">{data.id}</div>
    )
    parts.current = { "store.details.main": [Contact] }

    render(<StoreDetail />)

    expect(order(["currencies", "contact", "metadata"])).toEqual([
      "currencies",
      "contact",
      "metadata",
    ])
    expect(screen.getByTestId("contact").textContent).toBe("store_1")
  })

  it("keeps Idiomas behind the translations flag", () => {
    render(<StoreDetail />)
    expect(screen.queryByTestId("locales")).toBeNull()

    cleanup()
    flags.translation = true
    render(<StoreDetail />)
    expect(order(["currencies", "locales"])).toEqual(["currencies", "locales"])
  })

  it("names the page in its header, with the card's former description under it", () => {
    render(<StoreDetail />)

    const header = document.querySelector("[data-page-header]") as HTMLElement
    expect(header).toBeTruthy()
    expect(within(header).getByRole("heading", { level: 1 }).textContent).toBe(
      "store.page.general.title"
    )
    expect(
      within(header).getByText("store.page.general.description")
    ).toBeTruthy()
    // The header comes before the cards.
    expect(
      header.compareDocumentPosition(screen.getByTestId("general")) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it("keeps the outlet for the store's drawers", () => {
    render(<StoreDetail />)
    expect(screen.getByTestId("outlet")).toBeTruthy()
  })
})
