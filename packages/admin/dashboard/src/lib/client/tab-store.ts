/**
 * Pagly (F-32, Pagly-Core/pagly-admin-app#417): the store this tab was opened
 * on.
 *
 * A person's active store is one field of the user, shared by every tab they
 * have open. Switching to store B in one tab used to move a tab still open on
 * store A too: its next save landed in B. So every admin response of the
 * Pagly backend names the store it acted in (x-pagly-store: a tenant id, or
 * "none" for a platform admin's view of every store). The tab keeps the first
 * one it sees, for as long as the page lives, and sends it back on every
 * admin request; the backend refuses a request whose tab names another store
 * than the active one (409 active_store_changed). Once a response names
 * another store, the tab says so, once, and StoreChangedNotice asks to reload.
 *
 * It wraps `fetch` itself, not only the SDK: the plugins' admin pages and the
 * backend's own admin extensions call the API with plain `fetch`, and every
 * one of those requests must name the tab's store. The media library's uploads
 * go by XMLHttpRequest, for their progress, so that is watched too.
 *
 * When the session ends (a 401, or signing out here) the tab forgets its
 * store: whoever signs in next in it starts afresh.
 *
 * A backend without the header (plain core) names no store, and nothing
 * changes.
 */

export const TAB_STORE_HEADER = "x-pagly-store"
/**
 * The language the screens are in. It is what asks the backend to say its
 * errors in it: only screens that read `original_message` to tell refusals
 * apart may, and a tab open since before they did sends no such header.
 */
export const LANGUAGE_HEADER = "x-pagly-language"
/**
 * What the tab sends until it learns its store: the backend then reads the
 * person afresh, not from one server's few-seconds-old copy, so a tab that
 * loads right after a switch learns the new store.
 */
export const NEW_TAB = "new"

type Fetch = typeof globalThis.fetch

export type TabStore = {
  /** fetch, naming the tab's store on admin requests. */
  fetch: Fetch
  /** Has every admin request made with this XMLHttpRequest do as fetch does. */
  watch: (request: typeof XMLHttpRequest) => void
  /** The store the tab was opened on; null until the API named one. */
  store: () => string | null
  /** Whether the API has since named another store. */
  changed: () => boolean
  subscribe: (listener: () => void) => () => void
  /** This tab is switching store itself and is about to load again. */
  leave: () => void
  /** The session ended: the next one learns its store afresh. */
  forget: () => void
}

const urlOf = (input: RequestInfo | URL): string =>
  typeof input === "string"
    ? input
    : input instanceof URL
      ? input.href
      : input.url

/**
 * The server's answer to a request whose session ended, before any of Pagly's
 * code runs: it can't be put in the admin's language there, and every screen
 * shows an error's message as it comes.
 */
const SESSION_ENDED = "Unauthorized"

const sayEnded = async (
  response: Response,
  words: () => string
): Promise<Response> => {
  try {
    const body = await response.clone().json()
    if (body?.message !== SESSION_ENDED) {
      return response
    }
    const headers = new Headers(response.headers)
    headers.delete("content-length")
    headers.delete("content-encoding")
    return new Response(
      JSON.stringify({
        ...body,
        message: words(),
        original_message: body.message,
      }),
      { status: response.status, statusText: response.statusText, headers }
    )
  } catch {
    return response
  }
}

export type AdminWords = {
  /** What to say when the session ended, in the admin's language. */
  sessionEnded?: () => string
  /**
   * The language the screens are in, once known. The backend says its errors
   * in it. The cookie that keeps the merchant's choice ends with the browser,
   * and the choice itself doesn't (localStorage), so each request says it.
   */
  language?: () => string | undefined
}

export const createTabStore = ({
  fetch,
  origin,
  backendUrl,
  sessionEnded,
  language,
}: {
  fetch: Fetch
  origin: string
  backendUrl: string
} & AdminWords): TabStore => {
  const backend = new URL(backendUrl || "/", origin)
  const adminPath = `${backend.pathname.replace(/\/+$/, "")}/admin`

  const isAdminRequest = (input: RequestInfo | URL) => {
    try {
      const url = new URL(urlOf(input), origin)
      return (
        url.origin === backend.origin &&
        (url.pathname === adminPath || url.pathname.startsWith(`${adminPath}/`))
      )
    } catch {
      return false
    }
  }

  let store: string | null = null
  let changed = false
  let leaving = false
  const listeners = new Set<() => void>()

  const observe = (status: number, named: string | null) => {
    if (status === 401) {
      store = null
      return
    }
    if (!named) {
      return
    }
    if (store === null) {
      store = named
      return
    }
    if (named !== store && !changed && !leaving) {
      changed = true
      listeners.forEach((listener) => listener())
    }
  }

  /** What an admin request says of its tab, in headers it doesn't set itself. */
  const about = (): [name: string, value: string][] => {
    const spoken = language?.()
    return [
      [TAB_STORE_HEADER, store ?? NEW_TAB],
      ...(spoken ? [[LANGUAGE_HEADER, spoken] as [string, string]] : []),
    ]
  }

  const watch = (request: typeof XMLHttpRequest) => {
    const { open, send } = request.prototype
    const ours = new WeakSet<XMLHttpRequest>()

    request.prototype.open = function (
      this: XMLHttpRequest,
      ...args: unknown[]
    ) {
      ours.delete(this)
      if (isAdminRequest(args[1] as string | URL)) {
        ours.add(this)
      }
      return (open as (...all: unknown[]) => void).apply(this, args)
    } as typeof open

    request.prototype.send = function (this: XMLHttpRequest, body) {
      if (ours.has(this)) {
        for (const [name, value] of about()) {
          this.setRequestHeader(name, value)
        }
        this.addEventListener(
          "load",
          () => observe(this.status, this.getResponseHeader(TAB_STORE_HEADER)),
          { once: true }
        )
      }
      return send.call(this, body)
    }
  }

  const tabFetch: Fetch = async (input, init) => {
    if (!isAdminRequest(input)) {
      return fetch(input, init)
    }
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    )
    for (const [name, value] of about()) {
      if (!headers.has(name)) {
        headers.set(name, value)
      }
    }
    const response = await fetch(input, { ...init, headers })
    observe(
      response.status,
      response.headers?.get(TAB_STORE_HEADER) ?? null
    )
    return response.status === 401 && sessionEnded
      ? sayEnded(response, sessionEnded)
      : response
  }

  return {
    fetch: tabFetch,
    watch,
    store: () => store,
    changed: () => changed,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    leave: () => {
      leaving = true
    },
    forget: () => {
      store = null
    },
  }
}

let installed: TabStore | null = null

/**
 * Wraps the window's fetch, and its XMLHttpRequest, once, for the life of the page. Called when the
 * SDK is made, before any request goes out.
 */
export const installTabStore = (
  backendUrl: string,
  words: AdminWords = {}
): TabStore | null => {
  if (
    installed ||
    typeof window === "undefined" ||
    typeof window.fetch !== "function"
  ) {
    return installed
  }
  installed = createTabStore({
    fetch: window.fetch.bind(window),
    origin: window.location.origin,
    backendUrl,
    ...words,
  })
  window.fetch = installed.fetch
  if (typeof window.XMLHttpRequest === "function") {
    installed.watch(window.XMLHttpRequest)
  }
  return installed
}

/** The page's tab store, once installTabStore has run. */
export const tabStore = (): TabStore | null => installed
