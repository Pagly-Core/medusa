// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

const verify = vi.hoisted(() => vi.fn())

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("../../../hooks/api", () => ({
  useVerifyAuthMfaChallenge: () => ({ mutateAsync: verify, isPending: false }),
}))

import { MfaChallengeForm } from "../components/mfa-challenge-form"

const open = () =>
  render(
    <MemoryRouter>
      <MfaChallengeForm
        challenge={{ id: "mfac_1", methods: ["totp", "recovery_code"] } as any}
        onSuccess={vi.fn()}
      />
    </MemoryRouter>
  )

const press = () => fireEvent.click(screen.getByRole("button", { name: "login.mfa.verify" }))

afterEach(() => {
  cleanup()
  verify.mockReset()
})

describe("the sign-in's second step", () => {
  it("asks for the six digits, back at the code, and sends nothing", () => {
    open()
    expect(screen.queryByText("login.mfa.codeIncomplete")).toBeNull()

    // The code opens with the focus: moved away, the press brings it back.
    ;(document.activeElement as HTMLElement).blur()
    press()

    expect(screen.getByRole("alert").textContent).toBe("login.mfa.codeIncomplete")
    expect(document.activeElement?.tagName).toBe("INPUT")
    expect(verify).not.toHaveBeenCalled()
  })

  it("asks for the recovery code, and forgets it once one is typed", async () => {
    verify.mockResolvedValue("token")
    open()
    press()
    fireEvent.click(screen.getByRole("button", { name: "login.mfa.useRecoveryCode" }))
    expect(screen.queryByRole("alert")).toBeNull()

    press()
    expect(screen.getByRole("alert").textContent).toBe("login.mfa.recoveryCodeRequired")

    const input = screen.getByPlaceholderText("login.mfa.recoveryCodePlaceholder")
    expect(document.activeElement).toBe(input)
    fireEvent.change(input, { target: { value: "abcd-1234" } })
    expect(screen.queryByRole("alert")).toBeNull()

    press()
    await waitFor(() =>
      expect(verify).toHaveBeenCalledWith({ id: "mfac_1", method: "recovery_code", code: "abcd-1234" })
    )
  })
})
