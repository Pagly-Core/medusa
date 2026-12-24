import { describe, expect, it, vi } from "vitest"

import {
  createTabStore,
  LANGUAGE_HEADER,
  NEW_TAB,
  TAB_STORE_HEADER,
} from "../tab-store"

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
    // Until it learns its store, the tab says it is new: the API reads the
    // person afresh rather than from a server's few-seconds-old copy.
    expect(api.calls[0].headers.get(TAB_STORE_HEADER)).toBe(NEW_TAB)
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

  it("forgets its store when the session ends, so the next sign-in starts afresh", async () => {
    let active = "tnt_a"
    let status = 200
    const calls: Headers[] = []
    const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(new Headers(init?.headers))
      return new Response("{}", {
        status,
        headers: status === 401 ? {} : { [TAB_STORE_HEADER]: active },
      })
    })
    const tab = tabOn(fetch)
    await tab.fetch("/admin/products")
    expect(tab.store()).toBe("tnt_a")

    // The session ended (signed out elsewhere, or expired).
    status = 401
    await tab.fetch("/admin/products")
    expect(tab.store()).toBeNull()

    // Signed in again, after a switch to B meanwhile.
    status = 200
    active = "tnt_b"
    await tab.fetch("/admin/users/me")
    expect(calls[2].get(TAB_STORE_HEADER)).toBe(NEW_TAB)
    expect(tab.store()).toBe("tnt_b")
    expect(tab.changed()).toBe(false)
  })

  it("forgets its store when the person signs out here", async () => {
    let active = "tnt_a"
    const api = backend(() => active)
    const tab = tabOn(api.fetch)
    await tab.fetch("/admin/products")
    tab.forget()
    active = "tnt_b"
    await tab.fetch("/admin/users/me")
    expect(tab.store()).toBe("tnt_b")
    expect(tab.changed()).toBe(false)
  })

  /**
   * A session that ended is answered before any of Pagly's code runs, in
   * English ("Unauthorized"), and a form's toast shows it as it comes.
   */
  it("says that the session ended in the admin's words, and keeps the server's", async () => {
    const fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ message: "Unauthorized" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        })
    )
    const tab = createTabStore({
      fetch,
      origin: ORIGIN,
      backendUrl: "/",
      sessionEnded: () => "Tu sesión terminó. Iniciá sesión de nuevo.",
    })

    const response = await tab.fetch("/admin/products", { method: "POST" })
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({
      message: "Tu sesión terminó. Iniciá sesión de nuevo.",
      original_message: "Unauthorized",
    })
  })

  it("leaves any other 401 as it came", async () => {
    const body = { code: "token_expired", message: "The run's token ended" }
    const answers = [new Response(JSON.stringify(body), { status: 401 }), new Response("<html>", { status: 401 })]
    const tab = createTabStore({
      fetch: vi.fn(async () => answers.shift()!),
      origin: ORIGIN,
      backendUrl: "/",
      sessionEnded: () => "Tu sesión terminó. Iniciá sesión de nuevo.",
    })

    expect(await (await tab.fetch("/admin/products")).json()).toEqual(body)
    expect(await (await tab.fetch("/admin/products")).text()).toBe("<html>")
  })

  it("names the language of the screen on admin requests, so an error comes back in it", async () => {
    let language: string | undefined
    const api = backend(() => "tnt_a")
    const tab = createTabStore({
      fetch: api.fetch,
      origin: ORIGIN,
      backendUrl: "/",
      language: () => language,
    })

    // Before the texts are loaded there is no language to name: the browser's goes, as always.
    await tab.fetch("/admin/users/me")
    expect(api.calls[0].headers.has("accept-language")).toBe(false)
    expect(api.calls[0].headers.has(LANGUAGE_HEADER)).toBe(false)

    language = "en"
    await tab.fetch("/admin/orders")
    expect(api.calls[1].headers.get("accept-language")).toBe("en")
    // Every browser sends accept-language. This one says the screens can take an error in it.
    expect(api.calls[1].headers.get(LANGUAGE_HEADER)).toBe("en")

    // One that names its own keeps it, and a request to anything else isn't touched.
    await tab.fetch("/admin/orders", { headers: { "Accept-Language": "pt" } })
    await tab.fetch("/store/products")
    expect(api.calls[2].headers.get("accept-language")).toBe("pt")
    expect(api.calls[3].headers.has("accept-language")).toBe(false)
    expect(api.calls[3].headers.has(LANGUAGE_HEADER)).toBe(false)
  })
})

/** The library's uploads show their progress, which only XMLHttpRequest tells. */
describe("a request made without fetch", () => {
  class FakeRequest extends EventTarget {
    static sent: { url: string; headers: Record<string, string> }[] = []
    status = 0
    named: string | null = null
    url = ""
    headers: Record<string, string> = {}

    open(_method: string, url: string | URL) {
      this.url = String(url)
      this.headers = {}
    }
    setRequestHeader(name: string, value: string) {
      this.headers[name] = value
    }
    getResponseHeader(name: string) {
      return name === TAB_STORE_HEADER ? this.named : null
    }
    send(_body?: unknown) {
      FakeRequest.sent.push({ url: this.url, headers: this.headers })
    }
    answer(status: number, named: string | null) {
      this.status = status
      this.named = named
      this.dispatchEvent(new Event("load"))
    }
  }

  const setUp = () => {
    FakeRequest.sent = []
    const api = backend(() => "tnt_a")
    const tab = createTabStore({
      fetch: api.fetch,
      origin: ORIGIN,
      backendUrl: "/",
      language: () => "es",
    })
    class Request extends FakeRequest {}
    tab.watch(Request as unknown as typeof XMLHttpRequest)
    const ask = (url: string) => {
      const request = new Request()
      request.open("POST", url)
      request.send("body")
      return request
    }
    return { tab, ask }
  }

  it("names the tab's store and its language too", async () => {
    const { tab, ask } = setUp()
    ask("/admin/media-files")
    await tab.fetch("/admin/users/me")
    ask(`${ORIGIN}/admin/media-files`)

    expect(FakeRequest.sent.map(({ headers }) => headers)).toEqual([
      { [TAB_STORE_HEADER]: NEW_TAB, [LANGUAGE_HEADER]: "es" },
      { [TAB_STORE_HEADER]: "tnt_a", [LANGUAGE_HEADER]: "es" },
    ])
  })

  it("goes as it was to anything that isn't the admin's API: storage refuses headers it didn't sign", () => {
    const { ask } = setUp()
    ask("https://files.pagly.test/admin/a.png")
    ask("/store/products")

    expect(FakeRequest.sent.map(({ headers }) => headers)).toEqual([{}, {}])
  })

  it("learns of another store from its answer, and forgets it when the session ended", async () => {
    const { tab, ask } = setUp()
    await tab.fetch("/admin/users/me")

    ask("/admin/media-files").answer(200, "tnt_b")
    expect(tab.changed()).toBe(true)

    ask("/admin/media-files").answer(401, null)
    expect(tab.store()).toBeNull()
  })
})
