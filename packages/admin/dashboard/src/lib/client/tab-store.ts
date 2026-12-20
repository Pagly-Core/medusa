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
 * one of those requests must name the tab's store.
 *
 * When the session ends (a 401, or signing out here) the tab forgets its
 * store: whoever signs in next in it starts afresh.
 *
 * A backend without the header (plain core) names no store, and nothing
 * changes.
 */

export const TAB_STORE_HEADER = "x-pagly-store"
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

export const createTabStore = ({
  fetch,
  origin,
  backendUrl,
}: {
  fetch: Fetch
  origin: string
  backendUrl: string
}): TabStore => {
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

  const observe = (response: Response) => {
    if (response.status === 401) {
      store = null
      return
    }
    const named = response.headers?.get(TAB_STORE_HEADER) ?? null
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

  const tabFetch: Fetch = async (input, init) => {
    if (!isAdminRequest(input)) {
      return fetch(input, init)
    }
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    )
    if (!headers.has(TAB_STORE_HEADER)) {
      headers.set(TAB_STORE_HEADER, store ?? NEW_TAB)
    }
    const response = await fetch(input, { ...init, headers })
    observe(response)
    return response
  }

  return {
    fetch: tabFetch,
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
 * Wraps the window's fetch once, for the life of the page. Called when the
 * SDK is made, before any request goes out.
 */
export const installTabStore = (backendUrl: string): TabStore | null => {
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
  })
  window.fetch = installed.fetch
  return installed
}

/** The page's tab store, once installTabStore has run. */
export const tabStore = (): TabStore | null => installed
