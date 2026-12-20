// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

import { createTabStore, TAB_STORE_HEADER } from "../../../../lib/client/tab-store"
import { StoreChangedNotice } from "../store-changed-notice"

/**
 * Pagly (F-32): when another tab switches store, this one stops reading and
 * writing (the API refuses it) and asks, once, to be reloaded.
 */

afterEach(cleanup)

const tabWith = (stores: string[]) => {
  const fetch = vi.fn(
    async () => new Response("{}", { headers: { [TAB_STORE_HEADER]: stores.shift() ?? "tnt_b" } })
  )
  return createTabStore({ fetch, origin: "http://localhost", backendUrl: "/" })
}

describe("StoreChangedNotice", () => {
  it("shows nothing while the tab's store is the active one", async () => {
    const tab = tabWith(["tnt_a", "tnt_a"])
    render(<StoreChangedNotice tab={tab} reload={vi.fn()} />)
    await act(async () => {
      await tab.fetch("/admin/products")
      await tab.fetch("/admin/orders")
    })
    expect(screen.queryByText("app.storeChanged.title")).toBeNull()
  })

  it("asks to reload the tab once another tab switched store", async () => {
    const tab = tabWith(["tnt_a", "tnt_b"])
    const reload = vi.fn()
    render(<StoreChangedNotice tab={tab} reload={reload} />)
    await act(async () => {
      await tab.fetch("/admin/products")
      await tab.fetch("/admin/products")
    })
    expect(screen.getByText("app.storeChanged.title")).toBeTruthy()
    expect(screen.getByText("app.storeChanged.description")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "app.storeChanged.reload" }))
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
