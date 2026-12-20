import { describe, expect, it, vi } from "vitest"

import { createTabStore, TAB_STORE_HEADER } from "../tab-store"

/**
 * Pagly (F-32, Pagly-Core/pagly-admin-app#417): the person's active store is
 * one field of the user, shared by every tab. A tab keeps the first store the
 * API names (x-pagly-store) for its whole life and sends it back on every
 * admin request, so the API refuses a tab left open on store A after the
 * person switched to B in another one, instead of saving into B.
 */

const ORIGIN = "https://admin.pagly.test"

type Call = { url: string; headers: Headers }

/** A backend that answers every request in `store`, and records what it got. */
const backend = (store: () => string | null, status = 200) => {
  const calls: Call[] = []
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
    calls.push({
      url,
      headers: new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)),
    })
    const named = store()
    return new Response("{}", {
      status,
      headers: named ? { [TAB_STORE_HEADER]: named } : {},
    })
  })
  return { fetch, calls }
}

const tabOn = (fetch: typeof globalThis.fetch, backendUrl = "/") =>
  createTabStore({ fetch, origin: ORIGIN, backendUrl })

describe("createTabStore", () => {
  it("keeps the first store the API names and sends it on later admin requests", async () => {
    let active = "tnt_a"
    const api = backend(() => active)
    const tab = tabOn(api.fetch)

    await tab.fetch("/admin/users/me")
    expect(api.calls[0].headers.has(TAB_STORE_HEADER)).toBe(false)
    expect(tab.store()).toBe("tnt_a")

    await tab.fetch("/admin/products", { method: "POST", headers: { "content-type": "application/json" } })
    expect(api.calls[1].headers.get(TAB_STORE_HEADER)).toBe("tnt_a")
    expect(api.calls[1].headers.get("content-type")).toBe("application/json")

    // Another tab switched to B: this one still says A.
    active = "tnt_b"
    await tab.fetch(`${ORIGIN}/admin/orders?limit=20`)
    expect(api.calls[2].headers.get(TAB_STORE_HEADER)).toBe("tnt_a")
    expect(tab.store()).toBe("tnt_a")
  })

  it("names the tab's store on a Request too, keeping its own headers", async () => {
    const api = backend(() => "tnt_a")
    const tab = tabOn(api.fetch)
    await tab.fetch("/admin/stores")
    await tab.fetch(new Request(`${ORIGIN}/admin/products`, { headers: { authorization: "Bearer t" } }))
    expect(api.calls[1].headers.get(TAB_STORE_HEADER)).toBe("tnt_a")
    expect(api.calls[1].headers.get("authorization")).toBe("Bearer t")
  })

  it("says when the API names another store, once", async () => {
    let active = "tnt_a"
    const api = backend(() => active)
    const tab = tabOn(api.fetch)
    const listener = vi.fn()
    tab.subscribe(listener)

    await tab.fetch("/admin/products")
    expect(tab.changed()).toBe(false)

    active = "tnt_b"
    await tab.fetch("/admin/tenants")
    await tab.fetch("/admin/products")
    expect(tab.changed()).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it("does not call it a change when this tab is the one switching", async () => {
    let active = "tnt_a"
    const api = backend(() => active)
    const tab = tabOn(api.fetch)
    await tab.fetch("/admin/products")
    tab.leave()
    active = "tnt_b"
    await tab.fetch("/admin/products")
    expect(tab.changed()).toBe(false)
  })

  it("tells the view of every store from a store", async () => {
    let active = "none"
    const api = backend(() => active)
    const tab = tabOn(api.fetch)
    await tab.fetch("/admin/tenants")
    expect(tab.store()).toBe("none")
    active = "tnt_a"
    await tab.fetch("/admin/products")
    expect(tab.changed()).toBe(true)
  })

  it("leaves every other request alone", async () => {
    const api = backend(() => "tnt_a")
    const tab = tabOn(api.fetch)
    await tab.fetch("/admin/products")
    await tab.fetch("/auth/session", { method: "POST" })
    await tab.fetch("https://cdn.example.com/admin/logo.png")
    await tab.fetch("/administration")
    for (const call of api.calls.slice(1)) {
      expect(call.headers.has(TAB_STORE_HEADER)).toBe(false)
    }
  })

  it("follows a backend on its own address", async () => {
    const api = backend(() => "tnt_a")
    const tab = tabOn(api.fetch, "https://api.pagly.test")
    await tab.fetch("https://api.pagly.test/admin/products")
    await tab.fetch("https://api.pagly.test/admin/orders")
    await tab.fetch("/admin/products")
    expect(api.calls[1].headers.get(TAB_STORE_HEADER)).toBe("tnt_a")
    expect(api.calls[2].headers.has(TAB_STORE_HEADER)).toBe(false)
  })

  it("keeps nothing from a response that names no store", async () => {
    const api = backend(() => null, 401)
    const tab = tabOn(api.fetch)
    await tab.fetch("/admin/users/me")
    expect(tab.store()).toBeNull()
  })
})
