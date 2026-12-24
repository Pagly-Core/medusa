// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Pagly: where the panel's sign-in lands. The panel's first page is Home
 * (`/`, the plugin's Home page; stock core redirects `/` to Orders when no
 * plugin registers one), so a sign-in that came from no page lands there,
 * not on Orders. A sign-in that came from a page still goes back to it.
 *
 * Sign-ins with no page to go back to: after signing out, a typed or
 * bookmarked `/app/login`, the hand-off's and open-store's redirects to
 * `/app/login`, and the back-to-sign-in links of reset-password and invite.
 */

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: {
      language: "es",
      resolvedLanguage: "es",
      changeLanguage: vi.fn(),
      services: { languageDetector: { cacheUserLanguage: vi.fn() } },
    },
  }),
  Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey,
}))

const signIn = vi.fn()

vi.mock("../../../hooks/api", () => ({
  useAuthProviders: () => ({
    providers: [{ id: "emailpass", flow: "credentials" }],
    isLoading: false,
  }),
  useSignInWithEmailPass: () => ({ mutateAsync: signIn, isPending: false }),
}))

vi.mock("../../../providers/extension-provider", () => ({
  useExtension: () => ({ getWidgets: () => [] }),
}))

vi.mock("../components/cloud-auth-login", () => ({
  CloudAuthLogin: () => null,
}))

vi.mock("../components/sso-login", () => ({
  SsoLogin: () => null,
}))

// The two-step code card, reduced to the button that confirms it.
vi.mock("../components/mfa-challenge-card", () => ({
  MfaChallengeCard: ({
    onSuccess,
  }: {
    onSuccess: (token: string) => void | Promise<void>
  }) => (
    <button type="button" onClick={() => onSuccess("token")}>
      mfa-confirm
    </button>
  ),
}))

import { Login } from "../login"
import { signInLanding } from "../sign-in-landing"

const Where = () => <div data-testid="where">{useLocation().pathname}</div>

const renderLogin = (from?: string) =>
  render(
    <MemoryRouter
      initialEntries={[
        { pathname: "/login", state: from ? { from: { pathname: from } } : null },
      ]}
    >
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  )

const signInWithEmail = () => {
  fireEvent.change(screen.getByLabelText("login.email"), {
    target: { value: "ana@pagly.test" },
  })
  fireEvent.change(screen.getByLabelText("login.password"), {
    target: { value: "una-clave" },
  })
  fireEvent.click(screen.getByRole("button", { name: "login.submit" }))
}

const landedOn = async () => {
  const where = await screen.findByTestId("where")
  return where.textContent
}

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
  signIn.mockReset()
})

afterEach(() => {
  cleanup()
})

describe("where the panel's sign-in lands", () => {
  it("lands on Home when the sign-in came from no page", async () => {
    signIn.mockImplementation(async (_body, { onSuccess }) => onSuccess("token"))
    renderLogin()

    signInWithEmail()

    expect(await landedOn()).toBe("/")
  })

  it("lands on Home when the sign-in came from Home", async () => {
    signIn.mockImplementation(async (_body, { onSuccess }) => onSuccess("token"))
    renderLogin("/")

    signInWithEmail()

    expect(await landedOn()).toBe("/")
  })

  it("still goes back to the page the merchant came from", async () => {
    signIn.mockImplementation(async (_body, { onSuccess }) => onSuccess("token"))
    renderLogin("/orders")

    signInWithEmail()

    expect(await landedOn()).toBe("/orders")
  })

  it("lands on Home after the two-step code when it came from no page", async () => {
    signIn.mockImplementation(async (_body, { onSuccess }) =>
      onSuccess({
        mfa_challenge: { id: "mfac_1", methods: ["totp"] },
      })
    )
    renderLogin()

    signInWithEmail()
    fireEvent.click(await screen.findByRole("button", { name: "mfa-confirm" }))

    expect(await landedOn()).toBe("/")
  })

  it("goes back to the page after the two-step code when it came from one", async () => {
    signIn.mockImplementation(async (_body, { onSuccess }) =>
      onSuccess({
        mfa_challenge: { id: "mfac_1", methods: ["totp"] },
      })
    )
    renderLogin("/products")

    signInWithEmail()
    fireEvent.click(await screen.findByRole("button", { name: "mfa-confirm" }))

    expect(await landedOn()).toBe("/products")
  })
})

describe("signInLanding", () => {
  it("is Home with no state, no from or an empty path", () => {
    expect(signInLanding(undefined)).toBe("/")
    expect(signInLanding(null)).toBe("/")
    expect(signInLanding({})).toBe("/")
    expect(signInLanding({ from: {} })).toBe("/")
    expect(signInLanding({ from: { pathname: "" } })).toBe("/")
  })

  it("is the page the sign-in came from", () => {
    expect(signInLanding({ from: { pathname: "/products/prod_1" } })).toBe(
      "/products/prod_1"
    )
    expect(signInLanding({ from: { pathname: "/" } })).toBe("/")
  })

  // Accepting an invite signs in and comes back: its token is in the search.
  it("keeps the page's search, so an invite comes back with its token", () => {
    expect(
      signInLanding({
        from: { pathname: "/invite", search: "?token=abc&account=1" },
      })
    ).toBe("/invite?token=abc&account=1")
    expect(signInLanding({ from: { pathname: "/orders", search: "" } })).toBe(
      "/orders"
    )
    expect(signInLanding({ from: { search: "?token=abc" } })).toBe("/")
  })
})
