// @vitest-environment jsdom
import { FetchError } from "@medusajs/js-sdk"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Pagly: choosing a new password shows the password rule before sending, and
 * a password the backend rejects (400 `password_too_weak`) shows its words
 * under the field instead of a toast.
 */

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey,
}))

vi.mock("react-jwt", () => ({
  decodeToken: () => ({
    entity_id: "ana@pagly.test",
    provider: "emailpass",
    exp: 4102444800,
    iat: 1764000000,
  }),
}))

vi.mock("../../../components/common/logo-box", () => ({
  LogoBox: () => null,
}))

const toastError = vi.fn()

vi.mock("@medusajs/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@medusajs/ui")>()
  return {
    ...actual,
    toast: {
      ...actual.toast,
      error: (...args: unknown[]) => toastError(...args),
    },
  }
})

let updateError: Error | null = null
let requestError: Error | null = null

vi.mock("../../../hooks/api/auth", () => ({
  useResetPasswordForEmailPass: () => ({
    isPending: false,
    mutateAsync: async (
      _payload: { email: string },
      options: { onError?: (error: Error) => void }
    ) => {
      if (requestError) {
        options.onError?.(requestError)
      }
    },
  }),
  useUpdateProviderForEmailPass: () => ({
    isPending: false,
    mutateAsync: async (
      _payload: { password: string },
      options: { onSuccess?: () => void; onError?: (error: Error) => void }
    ) => {
      if (updateError) {
        options.onError?.(updateError)
      } else {
        options.onSuccess?.()
      }
    },
  }),
}))

import { ResetPassword } from "../reset-password"

const COMMON = "La contraseña no puede ser una contraseña común."

const renderReset = () =>
  render(
    <MemoryRouter initialEntries={["/reset-password?token=reset-token"]}>
      <ResetPassword />
    </MemoryRouter>
  )

const fillAndSend = (password: string) => {
  fireEvent.change(screen.getByPlaceholderText("resetPassword.newPassword"), {
    target: { value: password },
  })
  fireEvent.change(
    screen.getByPlaceholderText("resetPassword.repeatNewPassword"),
    { target: { value: password } }
  )
  fireEvent.click(
    screen.getByRole("button", { name: "resetPassword.resetPassword" })
  )
}

beforeEach(() => {
  toastError.mockReset()
  updateError = null
})

afterEach(() => {
  cleanup()
})

describe("choosing a new password with Pagly's password rule", () => {
  it("shows the rule under the new password before anything is sent", () => {
    renderReset()

    expect(screen.getByText("resetPassword.passwordRule")).toBeTruthy()
  })

  it("shows the backend's words for a weak password under the field, not in a toast", async () => {
    updateError = new FetchError(
      COMMON,
      "Bad Request",
      400,
      "password_too_weak"
    )
    renderReset()

    fillAndSend("password1234")

    expect(await screen.findByText(COMMON)).toBeTruthy()
    expect(toastError).not.toHaveBeenCalled()
  })

  it("keeps any other error in a toast", async () => {
    updateError = new FetchError("Invalid token", "Unauthorized", 401)
    renderReset()

    fillAndSend("una-clave-larga-2026")

    await vi.waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("login.errors.linkEnded")
    )
  })
})

/** /auth answers in English, so the screen says it in the admin's language. */
describe("ResetPassword, asking for the email", () => {
  it("says too many emails were asked for in the admin's words", async () => {
    requestError = new FetchError(
      "Too many password reset requests; try again later",
      "Too Many Requests",
      429,
      "too_many_requests"
    )
    render(
      <MemoryRouter initialEntries={["/reset-password"]}>
        <ResetPassword />
      </MemoryRouter>
    )

    fireEvent.change(document.querySelector("input")!, {
      target: { value: "ana@pagly.test" },
    })
    fireEvent.submit(document.querySelector("form")!)

    await vi.waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("login.errors.tooManyResets")
    )
  })
})
