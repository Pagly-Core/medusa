// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { TooltipProvider } from "@medusajs/ui"
import { afterEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("../../../../../../hooks/api", () => ({
  useDisableAuthMfa: () => ({ mutateAsync: call, isPending: false }),
  useVerifyAuthMfa: () => ({ mutateAsync: call, isPending: false }),
}))
vi.mock("../mfa-qr-code", () => ({ MfaQrCode: () => null }))

import { MfaDisableModal } from "../mfa-disable-modal"
import { MfaSetupModal } from "../mfa-setup-modal"

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as any

afterEach(() => {
  cleanup()
  call.mockReset()
})

describe.each([
  [
    "turning it off",
    "actions.disable",
    () => <MfaDisableModal factor={{ id: "f", provider: "totp" } as any} onClose={vi.fn()} onSuccess={vi.fn()} />,
  ],
  [
    "setting it up",
    "actions.confirm",
    () => (
      <MfaSetupModal
        setup={{ secret: "ABC", otpauth_url: "otpauth://x", mfa_factor: { id: "f" } } as any}
        onClose={vi.fn()}
      />
    ),
  ],
])("the two-step code, %s", (_, button, modal) => {
  it("asks for the six digits when pressed without them", () => {
    render(<TooltipProvider>{modal()}</TooltipProvider>)

    // The code opens with the focus: moved away, the press brings it back.
    ;(document.activeElement as HTMLElement).blur()
    fireEvent.click(screen.getByRole("button", { name: button }))

    expect(screen.getByRole("alert").textContent).toBe("profile.mfa.codeIncomplete")
    expect(document.activeElement?.tagName).toBe("INPUT")
    expect(call).not.toHaveBeenCalled()
  })
})
