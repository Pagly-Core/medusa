// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { cloneElement, type ReactElement } from "react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

/**
 * Pagly: someone who signs in to accept an invite, and does not remember
 * their password, still comes back to the invite after asking for a new one.
 */

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: {
      language: "es",
      resolvedLanguage: "es",
      changeLanguage: vi.fn(),
      services: {},
    },
  }),
  Trans: ({
    i18nKey,
    components,
  }: {
    i18nKey: string
    components: ReactElement[]
  }) => cloneElement(components[0], {}, i18nKey),
}))

vi.mock("../../../components/common/logo-box", () => ({
  LogoBox: () => null,
}))

const signIn = vi.fn()

vi.mock("../../../hooks/api", () => ({
  useAuthProviders: () => ({
    providers: [{ id: "emailpass", flow: "credentials" }],
    isLoading: false,
  }),
  useSignInWithEmailPass: () => ({ mutateAsync: signIn, isPending: false }),
}))

vi.mock("../../../hooks/api/auth", () => ({
  useResetPasswordForEmailPass: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useUpdateProviderForEmailPass: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
}))

vi.mock("../../../providers/extension-provider", () => ({
  useExtension: () => ({ getWidgets: () => [] }),
}))

vi.mock("../../login/components/cloud-auth-login", () => ({
  CloudAuthLogin: () => null,
}))

vi.mock("../../login/components/sso-login", () => ({
  SsoLogin: () => null,
}))

import { Login } from "../../login/login"
import { ResetPassword } from "../reset-password"

const InvitePage = () => <div>{`invite${useLocation().search}`}</div>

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
})

afterEach(() => {
  cleanup()
})

it("comes back to the invite through the forgotten password", async () => {
  signIn.mockImplementation(async (_body, { onSuccess }) => onSuccess("token"))
  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: "/login",
          state: { from: { pathname: "/invite", search: "?token=t" } },
        },
      ]}
    >
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/invite" element={<InvitePage />} />
        <Route path="*" element={<div>another page</div>} />
      </Routes>
    </MemoryRouter>
  )

  fireEvent.click(screen.getByRole("link", { name: "login.forgot" }))
  fireEvent.click(
    screen.getByRole("link", { name: "resetPassword.backToLogin" })
  )
  fireEvent.change(screen.getByLabelText("login.email"), {
    target: { value: "ana@pagly.test" },
  })
  fireEvent.change(screen.getByLabelText("login.password"), {
    target: { value: "una-clave" },
  })
  fireEvent.click(screen.getByRole("button", { name: "login.submit" }))

  expect(await screen.findByText("invite?token=t")).toBeTruthy()
})
