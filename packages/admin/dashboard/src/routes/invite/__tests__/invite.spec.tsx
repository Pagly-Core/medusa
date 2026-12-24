// @vitest-environment jsdom
import { FetchError } from "@medusajs/js-sdk"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Pagly: accepting an invite shows the password rule before sending, and a
 * password the backend rejects (400 `password_too_weak`) is a field error
 * that leaves the invite usable, not "the invite is invalid".
 */

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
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

vi.mock("../../../hooks/api/auth", () => ({
  useSignUpWithEmailPass: () => ({ mutateAsync: signUp, isPending: false }),
  useSignInWithEmailPass: () => ({ mutateAsync: signIn, isPending: false }),
}))

vi.mock("../../../hooks/api/invites", () => ({
  useAcceptInvite: () => ({ mutateAsync: acceptInvite, isPending: false }),
}))

// Nobody is signed in: the person invited is new.
vi.mock("../../../hooks/api/users", () => ({
  useMe: () => ({ user: undefined, isLoading: false }),
}))

vi.mock("../../../hooks/api/store-invites", () => ({
  useStoreInvite: () => ({}),
  useJoinStore: () => ({}),
}))

vi.mock("../../../hooks/api/tenants", () => ({
  useSwitchStore: () => ({}),
}))

vi.mock("../../../hooks/use-sign-out", () => ({
  useSignOut: () => vi.fn(),
}))

import { Invite } from "../invite"

const WEAK =
  "La contraseña tiene que tener al menos 10 caracteres e incluir números."

const renderInvite = () =>
  render(
    <MemoryRouter initialEntries={["/invite?token=invite-token"]}>
      <Invite />
    </MemoryRouter>
  )

const fillAndSend = (password: string) => {
  fireEvent.change(screen.getByPlaceholderText("fields.firstName"), {
    target: { value: "Ana" },
  })
  fireEvent.change(screen.getByPlaceholderText("fields.lastName"), {
    target: { value: "Pérez" },
  })
  fireEvent.change(screen.getByPlaceholderText("fields.password"), {
    target: { value: password },
  })
  fireEvent.change(screen.getByPlaceholderText("fields.repeatPassword"), {
    target: { value: password },
  })
  fireEvent.click(screen.getByRole("button", { name: "invite.createAccount" }))
}

beforeEach(() => {
  signUp.mockReset()
  signIn.mockReset()
  acceptInvite.mockReset()
})

afterEach(() => {
  cleanup()
})

describe("accepting an invite with Pagly's password rule", () => {
  it("shows the rule under the password before anything is sent", () => {
    renderInvite()

    expect(screen.getByText("invite.passwordRule")).toBeTruthy()
  })

  it("shows the backend's words for a weak password and keeps the invite usable", async () => {
    signUp.mockRejectedValue(
      new FetchError(WEAK, "Bad Request", 400, "password_too_weak")
    )
    renderInvite()

    fillAndSend("corta1")

    expect(await screen.findByText(WEAK)).toBeTruthy()
    expect(screen.queryByText("invite.invalidInvite")).toBeNull()
    expect(acceptInvite).not.toHaveBeenCalled()
    const send = screen.getByRole("button", {
      name: "invite.createAccount",
    }) as HTMLButtonElement
    expect(send.disabled).toBe(false)
  })

  it("says by each empty field what is missing, and sends nothing", async () => {
    renderInvite()

    fireEvent.click(screen.getByRole("button", { name: "invite.createAccount" }))

    const said = (placeholder: string) =>
      (screen.getByPlaceholderText(placeholder).getAttribute("aria-describedby") ?? "")
        .split(" ")
        .filter((id) => id.endsWith("-message"))
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join("")
    await waitFor(() => expect(said("fields.firstName")).not.toBe(""))
    for (const field of ["fields.lastName", "fields.password", "fields.repeatPassword"]) {
      expect(said(field), field).not.toBe("")
    }
    expect(said("fields.email")).toBe("")
    expect(signUp).not.toHaveBeenCalled()
  })

  // The account is made at /auth, which the backend doesn't translate.
  it.each([
    [
      "too many tries",
      new FetchError("Slow down", "", 429, "too_many_requests"),
      "login.errors.tooManyAttempts",
    ],
    ["no connection", new TypeError("Failed to fetch"), "login.errors.offline"],
    [
      "an answer nobody worded",
      new FetchError("An unknown error occurred.", "", 500),
      "login.errors.failed",
    ],
  ])("says %s as the sign-in does", async (_, error, said) => {
    signUp.mockRejectedValue(error)
    renderInvite()

    fillAndSend("una-clave-larga-2026")

    expect(await screen.findByText(said)).toBeTruthy()
    expect(screen.queryByText("errors.serverError")).toBeNull()
  })

  it("shows the words the backend gives a refusal of the invite", async () => {
    const said = "Esta tienda ya no está disponible."
    signUp.mockResolvedValue("auth-token")
    acceptInvite.mockRejectedValue(
      new FetchError(said, "", 404, "store_unavailable")
    )
    renderInvite()

    fillAndSend("una-clave-larga-2026")

    expect(await screen.findByText(said)).toBeTruthy()
  })

  it("lets the person send again with a better password", async () => {
    signUp
      .mockRejectedValueOnce(
        new FetchError(WEAK, "Bad Request", 400, "password_too_weak")
      )
      .mockResolvedValueOnce("auth-token")
    acceptInvite.mockResolvedValue({})
    renderInvite()

    fillAndSend("corta1")
    await screen.findByText(WEAK)

    fillAndSend("una-clave-larga-2026")

    await waitFor(() =>
      expect(acceptInvite).toHaveBeenCalledWith({
        email: "ana@pagly.test",
        first_name: "Ana",
        last_name: "Pérez",
        auth_token: "auth-token",
      })
    )
  })

  it("still calls an invite the backend refuses invalid", async () => {
    signUp.mockResolvedValue("auth-token")
    acceptInvite.mockRejectedValue(
      new FetchError("Invalid invite", "Bad Request", 400)
    )
    renderInvite()

    fillAndSend("una-clave-larga-2026")

    expect(await screen.findByText("invite.invalidInvite")).toBeTruthy()
    // Pressing it again says it again: a button never refuses by being off.
    const send = screen.getByRole("button", {
      name: "invite.createAccount",
    }) as HTMLButtonElement
    expect(send.disabled).toBe(false)
  })
})
