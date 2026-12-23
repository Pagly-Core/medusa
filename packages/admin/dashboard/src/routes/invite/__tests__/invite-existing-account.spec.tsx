// @vitest-environment jsdom
import { FetchError } from "@medusajs/js-sdk"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Pagly: one account works across stores, so the person invited may already
 * have one (Pagly-Core/pagly-admin-app). They never fill in the form that
 * creates an account: they sign in as anywhere else, two-step code included,
 * come back to the invite, and join the store when they press Aceptar.
 */

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, string>) =>
      vars ? [key, ...Object.values(vars)].join(" ") : key,
    i18n: { language: "es", resolvedLanguage: "es", changeLanguage: vi.fn() },
  }),
}))

vi.mock("react-jwt", () => ({
  decodeToken: () => ({
    id: "invite_1",
    jti: "jti_1",
    exp: 4102444800,
    iat: 1764000000,
    email: "ana@pagly.test",
  }),
}))

vi.mock("../../../components/common/logo-box", () => ({
  LogoBox: () => null,
}))

const signUp = vi.fn()
const signIn = vi.fn()
const acceptInvite = vi.fn()
const signOut = vi.fn()
const join = vi.fn()
const switchStore = vi.fn()
const refetchMe = vi.fn()

let me: { email: string } | undefined
let meLoading = false
let storeInvite: Record<string, unknown>
const askedFor: unknown[] = []

vi.mock("../../../hooks/api/auth", () => ({
  useSignUpWithEmailPass: () => ({ mutateAsync: signUp, isPending: false }),
  useSignInWithEmailPass: () => ({ mutateAsync: signIn, isPending: false }),
}))

vi.mock("../../../hooks/api/invites", () => ({
  useAcceptInvite: () => ({ mutateAsync: acceptInvite, isPending: false }),
}))

vi.mock("../../../hooks/api/users", () => ({
  useMe: () => ({ user: me, isLoading: meLoading, refetch: refetchMe }),
}))

vi.mock("../../../hooks/api/store-invites", () => ({
  useStoreInvite: (token: string) => {
    askedFor.push(token)
    return storeInvite
  },
  useJoinStore: () => ({ mutateAsync: join, isPending: false }),
}))

vi.mock("../../../hooks/api/tenants", () => ({
  useSwitchStore: () => ({ mutate: switchStore, isPending: false }),
}))

vi.mock("../../../hooks/use-sign-out", () => ({
  useSignOut: (options?: unknown) => () => signOut(options),
}))

import { Invite } from "../invite"

const Where = () => {
  const { pathname, state } = useLocation()
  return <div data-testid="where">{JSON.stringify({ pathname, state })}</div>
}

const invitePage = (search = "?token=invite-token&account=1") => (
  <MemoryRouter initialEntries={[`/invite${search}`]}>
    <Routes>
      <Route path="/invite" element={<Invite />} />
      <Route path="*" element={<Where />} />
    </Routes>
  </MemoryRouter>
)

const renderInvite = (search?: string) => render(invitePage(search))

const button = (name: string) => screen.getByRole("button", { name })
const form = () => screen.queryByPlaceholderText("fields.repeatPassword")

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
  for (const mock of [
    signUp,
    signIn,
    acceptInvite,
    signOut,
    join,
    switchStore,
    refetchMe,
  ]) {
    mock.mockReset()
  }
  askedFor.length = 0
  me = undefined
  meLoading = false
  storeInvite = {
    data: { store: { id: "tnt_1", name: "Luna" }, joined: false },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }
})

afterEach(() => {
  cleanup()
})

describe("an invite for someone who already has an account", () => {
  it("asks them to sign in, not to create an account, and comes back to the invite", () => {
    renderInvite()

    expect(form()).toBeNull()
    expect(
      screen.getByText("invite.join.signInHint ana@pagly.test")
    ).toBeTruthy()

    fireEvent.click(screen.getByRole("link", { name: "invite.join.signIn" }))

    const where = JSON.parse(screen.getByTestId("where").textContent!)
    expect(where.pathname).toBe("/login")
    expect(where.state.from).toMatchObject({
      pathname: "/invite",
      search: "?token=invite-token&account=1",
    })
  })

  it("shows nothing to press until it knows who is signed in", () => {
    meLoading = true
    renderInvite()

    expect(screen.queryAllByRole("button", { name: /^invite\./ })).toEqual([])
    expect(form()).toBeNull()
  })

  it("names the store to the invited person, and joins it only when they accept", async () => {
    me = { email: "ana@pagly.test" }
    join.mockResolvedValue({
      store: { id: "tnt_1", name: "Luna" },
      joined: true,
    })
    renderInvite()

    expect(screen.getByText("invite.join.title Luna")).toBeTruthy()
    expect(askedFor).toContain("invite-token")
    expect(join).not.toHaveBeenCalled()

    fireEvent.click(button("invite.join.accept"))

    expect(await screen.findByText("invite.join.joinedTitle Luna")).toBeTruthy()
    expect(join).toHaveBeenCalledTimes(1)
    // The person's other tabs stay on their store until they ask for this one.
    expect(switchStore).not.toHaveBeenCalled()

    fireEvent.click(button("invite.join.enter Luna"))
    expect(switchStore).toHaveBeenCalledWith("tnt_1")
  })

  // Accepting uses the invite up, so reading it again (the browser's focus
  // coming back does) finds none.
  it("still says they joined when the used invite is read again", async () => {
    me = { email: "ana@pagly.test" }
    join.mockResolvedValue({
      store: { id: "tnt_1", name: "Luna" },
      joined: true,
    })
    const { rerender } = renderInvite()
    fireEvent.click(button("invite.join.accept"))
    await screen.findByText("invite.join.joinedTitle Luna")

    storeInvite = {
      ...storeInvite,
      error: new FetchError("no", "Not Found", 404, "invite_invalid"),
    }
    rerender(invitePage())

    expect(screen.getByText("invite.join.joinedTitle Luna")).toBeTruthy()
    expect(screen.queryByText("invite.join.errors.invalid")).toBeNull()
  })

  it("lets the invited person in without the link's hint too", () => {
    me = { email: "ana@pagly.test" }
    renderInvite("?token=invite-token")

    expect(screen.getByText("invite.join.title Luna")).toBeTruthy()
    expect(form()).toBeNull()
  })

  // An account made before emails were stored in lowercase is the same person.
  it("takes the invited person's account whatever the case of its email", () => {
    me = { email: "Ana@Pagly.test" }
    renderInvite()

    expect(screen.getByText("invite.join.title Luna")).toBeTruthy()
    expect(screen.queryByText("invite.join.otherTitle")).toBeNull()
  })

  it("lets them leave it for later, and joins nothing", () => {
    me = { email: "ana@pagly.test" }
    renderInvite()

    fireEvent.click(screen.getByRole("link", { name: "invite.join.notNow" }))

    const where = JSON.parse(screen.getByTestId("where").textContent!)
    expect(where.pathname).toBe("/")
    expect(join).not.toHaveBeenCalled()
  })

  it("says so when they are already in the store", () => {
    me = { email: "ana@pagly.test" }
    storeInvite = {
      ...storeInvite,
      data: { store: { id: "tnt_1", name: "Luna" }, joined: true },
    }
    renderInvite()

    expect(screen.getByText("invite.join.joinedTitle Luna")).toBeTruthy()
    expect(
      screen.queryByRole("button", { name: "invite.join.accept" })
    ).toBeNull()
  })

  it("asks someone signed in with another account to change it, and comes back", () => {
    me = { email: "otra@pagly.test" }
    renderInvite()

    expect(
      screen.getByText("invite.join.otherHint ana@pagly.test otra@pagly.test")
    ).toBeTruthy()
    // Nothing of the store is asked for as someone else.
    expect(askedFor).toEqual([])

    fireEvent.click(button("invite.join.changeAccount"))
    expect(signOut).toHaveBeenCalledWith({
      from: expect.objectContaining({
        pathname: "/invite",
        search: "?token=invite-token&account=1",
      }),
    })
  })

  it.each([
    ["invite_invalid", "invite.join.errors.invalid"],
    ["invite_stale", "invite.join.errors.stale"],
    ["store_unavailable", "invite.join.errors.storeUnavailable"],
  ])("says what is wrong with an invite refused as %s", (code, message) => {
    me = { email: "ana@pagly.test" }
    storeInvite = {
      ...storeInvite,
      data: undefined,
      error: new FetchError("no", "Forbidden", 403, code),
    }
    renderInvite()

    expect(screen.getByText(message)).toBeTruthy()
    expect(
      screen.queryByRole("button", { name: "invite.join.accept" })
    ).toBeNull()
  })

  it("offers to try again when the invite could not be read", () => {
    me = { email: "ana@pagly.test" }
    const refetch = vi.fn()
    storeInvite = {
      data: undefined,
      isLoading: false,
      error: new FetchError("boom", "Server Error", 500),
      refetch,
    }
    renderInvite()

    expect(screen.getByText("invite.join.errors.failed")).toBeTruthy()
    fireEvent.click(button("invite.join.retry"))
    expect(refetch).toHaveBeenCalled()
  })

  it("says why an accept failed and lets them press again", async () => {
    me = { email: "ana@pagly.test" }
    join.mockRejectedValueOnce(new FetchError("boom", "Server Error", 500))
    renderInvite()

    fireEvent.click(button("invite.join.accept"))

    expect(await screen.findByText("invite.join.errors.failed")).toBeTruthy()
    expect((button("invite.join.accept") as HTMLButtonElement).disabled).toBe(
      false
    )
  })
})

describe("the form that creates an account", () => {
  const fillAndSend = () => {
    for (const [field, value] of [
      ["fields.firstName", "Ana"],
      ["fields.lastName", "Pérez"],
      ["fields.password", "una-clave-larga-2026"],
      ["fields.repeatPassword", "una-clave-larga-2026"],
    ]) {
      fireEvent.change(screen.getByPlaceholderText(field), {
        target: { value },
      })
    }
    fireEvent.click(button("invite.createAccount"))
  }

  it("is still what someone new sees", () => {
    renderInvite("?token=invite-token")

    expect(form()).toBeTruthy()
  })

  // The new account's request would go out as the person signed in, and the
  // backend answers for them, not for the invited one.
  it("waits for a person signed in with another account to sign out, and stays on the invite", () => {
    me = { email: "otra@pagly.test" }
    renderInvite("?token=invite-token")

    expect(form()).toBeNull()
    expect(
      screen.getByText("invite.join.otherHint ana@pagly.test otra@pagly.test")
    ).toBeTruthy()

    // Whoever is invited has no account to sign in with: not the sign-in page.
    fireEvent.click(button("invite.join.changeAccount"))
    expect(signOut).toHaveBeenCalledWith({ stay: true })
  })

  it("says an invite that ended since is no use, and lets them press again", async () => {
    signUp.mockRejectedValue(
      new FetchError(
        "Solo una persona invitada",
        "Forbidden",
        403,
        "invite_required"
      )
    )
    renderInvite("?token=invite-token")

    fillAndSend()

    expect(await screen.findByText("invite.invalidInvite")).toBeTruthy()
    expect((button("invite.createAccount") as HTMLButtonElement).disabled).toBe(
      false
    )
  })

  // The account was made after the email went out: two invites, one accepted.
  it("sends to the sign-in an email the backend says has an account by now", async () => {
    signUp.mockRejectedValue(
      new FetchError("Ya existe", "Unauthorized", 401, "account_exists")
    )
    renderInvite("?token=invite-token")

    fillAndSend()

    expect(
      await screen.findByText("invite.join.signInHint ana@pagly.test")
    ).toBeTruthy()
    expect(signIn).not.toHaveBeenCalled()
    expect(acceptInvite).not.toHaveBeenCalled()
    expect(screen.queryByText("errors.serverError")).toBeNull()
  })

  // As before: a login that no account uses yet still accepts.
  it("still signs in with a login that exists and accepts with it", async () => {
    signUp.mockRejectedValue(
      new FetchError("Identity with email already exists", "Unauthorized", 401)
    )
    signIn.mockResolvedValue("auth-token")
    acceptInvite.mockResolvedValue({})
    renderInvite("?token=invite-token")

    fillAndSend()

    await waitFor(() =>
      expect(acceptInvite).toHaveBeenCalledWith(
        expect.objectContaining({ auth_token: "auth-token" })
      )
    )
  })
})
