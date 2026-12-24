// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Pagly: what the invite page really asks the backend, with nothing faked but
 * the network. The invite's token is a way into the store for the invited
 * person: it goes in a header or a body, never in an address, which access
 * logs keep. They keep the page a request comes from too, which the admin's
 * page itself takes care of (lib/__tests__/referrer-policy.spec.ts).
 */

type Asked = {
  method: string
  path: string
  headers: Headers
  body: unknown
}

const network = vi.hoisted(() => {
  const state = {
    answer: (_: { method: string; path: string }): [number, unknown] => [
      404,
      {},
    ],
    asked: [] as unknown[],
  }
  // What the build defines, and the client reads as it loads.
  Object.assign(globalThis, {
    __AUTH_TYPE__: "session",
    __JWT_TOKEN_STORAGE_KEY__: "",
  })
  // Before the client is imported: it wraps the fetch it finds.
  globalThis.fetch = (async (
    input: RequestInfo | URL,
    init: RequestInit = {}
  ) => {
    const url = new URL(String(input), "http://admin.test")
    const request = {
      method: (init.method ?? "GET").toUpperCase(),
      path: `${url.pathname}${url.search}`,
    }
    state.asked.push({
      ...request,
      headers: new Headers(init.headers),
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    })
    const [status, body] = state.answer(request)
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
  return state
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, string>) =>
      vars ? [key, ...Object.values(vars)].join(" ") : key,
    i18n: { language: "es", resolvedLanguage: "es", changeLanguage: vi.fn() },
  }),
}))

vi.mock("../../../components/common/logo-box", () => ({
  LogoBox: () => null,
}))

import { queryClient } from "../../../lib/query-client"
import { Invite } from "../invite"

const encoded = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url")

const TOKEN = [
  encoded({ alg: "HS256", typ: "JWT" }),
  encoded({
    id: "invite_1",
    jti: "jti_1",
    exp: 4102444800,
    iat: 1764000000,
    email: "ana@pagly.test",
  }),
  "signature",
].join(".")

const STORE = { id: "tnt_1", name: "Luna" }

const asked = () => network.asked as Asked[]
const askedFor = (method: string, path: string) =>
  asked().filter((one) => one.method === method && one.path === path)

const renderInvite = (search = `?token=${TOKEN}`) =>
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/invite${search}`]}>
        <Routes>
          <Route path="/invite" element={<Invite />} />
          <Route path="/login" element={<div>login page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
  network.asked.length = 0
  queryClient.clear()
  queryClient.setDefaultOptions({ queries: { retry: false } })
})

afterEach(() => {
  cleanup()
})

describe("what an invite asks the backend", () => {
  it("reads the invite and joins its store, with the token in no address", async () => {
    network.answer = ({ method, path }) => {
      if (path === "/admin/users/me") {
        return [200, { user: { id: "user_1", email: "ana@pagly.test" } }]
      }
      if (path === "/admin/tenants/join") {
        return [200, { store: STORE, joined: method === "POST" }]
      }
      return [404, {}]
    }
    renderInvite()

    fireEvent.click(
      await screen.findByRole("button", { name: "invite.join.accept" })
    )
    await screen.findByText("invite.join.joinedTitle Luna")

    const [read] = askedFor("GET", "/admin/tenants/join")
    expect(read?.headers.get("x-pagly-invite")).toBe(TOKEN)
    const joins = askedFor("POST", "/admin/tenants/join")
    expect(joins.map((one) => one.body)).toEqual([{ token: TOKEN }])
    expect(asked().filter((one) => one.path.includes(TOKEN))).toEqual([])
  })

  // The backend makes a login for an invited email only with the invite's own
  // token, and answers anyone else the same whoever the email belongs to.
  it("makes a new person's login with the invite's token", async () => {
    network.answer = ({ path }) => {
      if (path === "/auth/user/emailpass/register") {
        return [200, { token: "new-login" }]
      }
      return path === "/admin/users/me"
        ? [401, { message: "Unauthorized" }]
        : [200, { user: { id: "user_1" } }]
    }
    renderInvite()

    const password = "a-long-password-1"
    await screen.findByPlaceholderText("fields.repeatPassword")
    for (const [field, value] of [
      ["fields.firstName", "Ana"],
      ["fields.lastName", "Pérez"],
      ["fields.password", password],
      ["fields.repeatPassword", password],
    ]) {
      fireEvent.change(screen.getByPlaceholderText(field), {
        target: { value },
      })
    }
    fireEvent.click(
      screen.getByRole("button", { name: "invite.createAccount" })
    )
    await waitFor(() =>
      expect(
        asked().filter((one) => one.path.startsWith("/admin/invites/accept"))
      ).toHaveLength(1)
    )

    const [register, ...more] = askedFor(
      "POST",
      "/auth/user/emailpass/register"
    )
    expect(more).toEqual([])
    expect(register?.headers.get("x-pagly-invite")).toBe(TOKEN)
    expect(register?.body).toEqual({ email: "ana@pagly.test", password })
    const accept = asked().find((one) =>
      one.path.startsWith("/admin/invites/accept")
    )
    expect(accept?.headers.get("authorization")).toBe("Bearer new-login")
  })

  it("signs another person out and shows the invited one the form, on the same page", async () => {
    let signedIn = true
    network.answer = ({ method, path }) => {
      if (path === "/admin/users/me") {
        return signedIn
          ? [200, { user: { id: "user_2", email: "otra@pagly.test" } }]
          : [401, { message: "Unauthorized" }]
      }
      if (method === "DELETE" && path === "/auth/session") {
        signedIn = false
        return [200, { success: true }]
      }
      return [404, {}]
    }
    renderInvite()

    fireEvent.click(
      await screen.findByRole("button", { name: "invite.join.changeAccount" })
    )

    expect(
      await screen.findByPlaceholderText("fields.repeatPassword")
    ).toBeTruthy()
    expect(screen.queryByText("login page")).toBeNull()
    expect(askedFor("DELETE", "/auth/session")).toHaveLength(1)
    // Nothing of the store was asked for as the other person.
    expect(askedFor("GET", "/admin/tenants/join")).toEqual([])
  })
})
