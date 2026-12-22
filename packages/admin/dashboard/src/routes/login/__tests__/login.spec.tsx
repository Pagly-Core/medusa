// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { FetchError } from "@medusajs/js-sdk"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Pagly: the panel's sign-in, as the Companion App Figma draws it
 * (2026-12-20, frames 9307:1592 and 9337:1089). A top bar with the language
 * switch, the capybara with the mate beside the card (a banner on a phone),
 * and a card with labelled fields, "¿La olvidaste?" by the password and a
 * link to create a store. The link goes to the catalog store's address and
 * the capybara plays from Pagly's media CDN (owner's answer, 2026-12-20);
 * each is left out when the admin build has no address for it.
 */

const changeLanguage = vi.fn()
const cacheUserLanguage = vi.fn()

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: {
      language: "es",
      resolvedLanguage: "es",
      changeLanguage,
      services: { languageDetector: { cacheUserLanguage } },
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
  useExtension: () => ({
    getWidgets: (zone: string) => [() => <div>{`widget:${zone}`}</div>],
  }),
}))

vi.mock("../components/cloud-auth-login", () => ({
  CloudAuthLogin: () => <div>cloud-auth-login</div>,
}))

vi.mock("../components/sso-login", () => ({
  SsoLogin: () => <div>sso-login</div>,
}))

import { PAGLY_LOGOTYPE } from "../../../components/common/pagly-brand"
import { Login } from "../login"

const globals = globalThis as {
  __PAGLY_ENTRY_URL__?: string
  __PAGLY_MEDIA_URL__?: string
}

const FILMS = "https://cdn.pagly-staging.link/platform/entry/v1"

let wide = true
let reduced = false

const stubMedia = () => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("reduce") ? reduced : wide,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

const renderLogin = (from?: string) =>
  render(
    <MemoryRouter
      initialEntries={[
        { pathname: "/login", state: from ? { from: { pathname: from } } : null },
      ]}
    >
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/orders" element={<div>orders-page</div>} />
        <Route path="/products" element={<div>products-page</div>} />
      </Routes>
    </MemoryRouter>
  )

beforeEach(() => {
  wide = true
  reduced = false
  stubMedia()
  globals.__PAGLY_ENTRY_URL__ = "https://pagly-staging.link/"
  globals.__PAGLY_MEDIA_URL__ = "https://cdn.pagly-staging.link/"
  signIn.mockReset()
  changeLanguage.mockReset()
  cacheUserLanguage.mockReset()
})

afterEach(() => {
  cleanup()
  delete globals.__PAGLY_ENTRY_URL__
  delete globals.__PAGLY_MEDIA_URL__
})

describe("the top bar", () => {
  it("wears the black logotype alone, 80 by 40, as the entry frames draw it", () => {
    const { container } = renderLogin()

    const logo = container.querySelector("header svg")!
    expect(logo.getAttribute("viewBox")).toBe(PAGLY_LOGOTYPE.viewBox)
    expect(logo.querySelector("path")?.getAttribute("d")).toBe(PAGLY_LOGOTYPE.d)
    expect(logo.getAttribute("class")).toContain("h-10 w-20")
    expect(screen.getByRole("img", { name: "Pagly" })).toBe(logo)
    // The word is the drawing: nothing beside it says Pagly again.
    expect(screen.queryByText("Pagly")).toBeNull()
  })

  it("turns light on the dark theme", () => {
    const { container } = renderLogin()

    const logo = container.querySelector("header svg")!
    expect(logo.getAttribute("class")).toContain("text-[#303030]")
    expect(logo.getAttribute("class")).toContain("dark:text-ui-fg-base")
    expect(logo.querySelector("path")?.getAttribute("fill")).toBe("currentColor")
  })
})

describe("the panel's sign-in card", () => {
  it("has the frame's title, labelled fields, the forgot link and Ingresar", () => {
    renderLogin()

    expect(screen.getByRole("heading", { name: "login.title" })).toBeTruthy()
    expect(screen.getByText("login.hint")).toBeTruthy()
    expect(screen.getByLabelText("login.email")).toBeTruthy()
    expect(screen.getByLabelText("login.password")).toBeTruthy()
    const forgot = screen.getByRole("link", { name: "login.forgot" })
    expect(forgot.getAttribute("href")).toBe("/reset-password")
    expect(screen.getByRole("button", { name: "login.submit" })).toBeTruthy()
  })

  it("shows and hides the password", () => {
    renderLogin()

    const password = screen.getByLabelText("login.password")
    expect(password.getAttribute("type")).toBe("password")
    fireEvent.click(screen.getByRole("button", { name: "login.showPassword" }))
    expect(password.getAttribute("type")).toBe("text")
    fireEvent.click(screen.getByRole("button", { name: "login.hidePassword" }))
    expect(password.getAttribute("type")).toBe("password")
  })

  it("links to create a store on the catalog store", () => {
    renderLogin()

    expect(screen.getByText("login.noStore")).toBeTruthy()
    const create = screen.getByRole("link", { name: "login.createStore" })
    expect(create.getAttribute("href")).toBe(
      "https://pagly-staging.link/crear-tienda"
    )
  })

  it("leaves the link out when the build has no catalog address", () => {
    delete globals.__PAGLY_ENTRY_URL__
    renderLogin()

    expect(screen.queryByRole("link", { name: "login.createStore" })).toBeNull()
    expect(screen.queryByText("login.noStore")).toBeNull()
    expect(screen.getAllByRole("img", { name: "login.media" }).length).toBeGreaterThan(0)
  })

  it("leaves the capybara out when the build has no media address", () => {
    delete globals.__PAGLY_MEDIA_URL__
    const { container } = renderLogin()

    expect(screen.queryByRole("img", { name: "login.media" })).toBeNull()
    expect(container.querySelector("video")).toBeNull()
    expect(container.querySelector("img")).toBeNull()
    expect(screen.getByRole("link", { name: "login.createStore" })).toBeTruthy()
  })

  it("keeps the widget zones, the cloud and SSO sign-ins", () => {
    renderLogin()

    expect(screen.getByText("widget:login.before")).toBeTruthy()
    expect(screen.getByText("widget:login.after")).toBeTruthy()
    expect(screen.getByText("cloud-auth-login")).toBeTruthy()
    expect(screen.getByText("sso-login")).toBeTruthy()
  })

  it("goes back to the page the merchant came from once signed in", async () => {
    signIn.mockImplementation(async (_body, { onSuccess }) => onSuccess("token"))
    renderLogin("/products")

    fireEvent.change(screen.getByLabelText("login.email"), {
      target: { value: "ana@pagly.test" },
    })
    fireEvent.change(screen.getByLabelText("login.password"), {
      target: { value: "una-clave" },
    })
    fireEvent.click(screen.getByRole("button", { name: "login.submit" }))

    await waitFor(() => expect(screen.getByText("products-page")).toBeTruthy())
    expect(signIn.mock.calls[0][0]).toEqual({
      email: "ana@pagly.test",
      password: "una-clave",
    })
  })
})

describe("pressing Ingresar", () => {
  const saidBy = (label: string) => {
    const field = screen.getByLabelText(label)
    const ids = (field.getAttribute("aria-describedby") ?? "").split(" ")
    return ids.map((id) => document.getElementById(id)?.textContent ?? "").join("")
  }

  it("says by each empty field what is missing, and sends nothing", async () => {
    signIn.mockClear()
    renderLogin("/products")

    fireEvent.click(screen.getByRole("button", { name: "login.submit" }))

    await waitFor(() => expect(saidBy("login.email")).not.toBe(""))
    expect(saidBy("login.password")).not.toBe("")
    expect(document.activeElement).toBe(screen.getByLabelText("login.email"))
    expect(signIn).not.toHaveBeenCalled()
  })

  it("says a refused email and password under the password, once", async () => {
    signIn.mockImplementation(async (_body, { onError }) =>
      onError(new FetchError("Correo o contraseña incorrectos", "Unauthorized", 401))
    )
    renderLogin("/products")
    fireEvent.change(screen.getByLabelText("login.email"), {
      target: { value: "ana@pagly.test" },
    })
    fireEvent.change(screen.getByLabelText("login.password"), {
      target: { value: "otra-clave" },
    })
    fireEvent.click(screen.getByRole("button", { name: "login.submit" }))

    await waitFor(() =>
      expect(saidBy("login.password")).toBe("Correo o contraseña incorrectos")
    )
    expect(saidBy("login.email")).toBe("")
  })
})

describe("the capybara beside the card", () => {
  const sources = (container: HTMLElement) =>
    [...container.querySelectorAll("video source")].map((s) =>
      s.getAttribute("src")
    )

  it("plays only the tall film on a wide screen", async () => {
    const { container } = renderLogin()

    await waitFor(() => expect(sources(container).length).toBe(2))
    expect(sources(container)).toEqual([
      `${FILMS}/mate-tall.webm`,
      `${FILMS}/mate-tall.mp4`,
    ])
  })

  // The merchant, 2026-12-20: on a large screen the film filled the column's width and its head was cut off at the
  // top. The tall film is 3:4 on a flat lilac ground: shown whole, standing on the column's bottom, on that lilac.
  it("shows the whole tall film on a wide screen, standing on the bottom, never cropped", async () => {
    const { container } = renderLogin()

    await waitFor(() => expect(container.querySelector("video")).toBeTruthy())
    const film = container.querySelector("video") as HTMLElement
    expect(film.className).toContain("object-contain")
    expect(film.className).toContain("object-bottom")
    expect(film.className).not.toContain("object-cover")
    const column = film.closest("[role=img]")?.parentElement as HTMLElement
    expect(column.style.backgroundColor).toBe("rgb(229, 216, 241)")
  })

  it("plays only the wide film as the banner on a phone", async () => {
    wide = false
    stubMedia()
    const { container } = renderLogin()

    await waitFor(() => expect(sources(container).length).toBe(2))
    expect(sources(container)[0]).toBe(`${FILMS}/mate-wide.webm`)
  })

  it("shows the still and no film under reduced motion", async () => {
    reduced = true
    stubMedia()
    const { container } = renderLogin()

    await act(async () => {})
    expect(container.querySelector("video")).toBeNull()
    const stills = [...container.querySelectorAll("img")].map((i) =>
      i.getAttribute("src")
    )
    expect(stills).toContain(`${FILMS}/mate-tall.webp`)
  })
})

describe("the language switch", () => {
  it("switches to English and remembers it", () => {
    renderLogin()

    const group = screen.getByRole("group", { name: "login.language" })
    expect(group).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "English" }))

    expect(changeLanguage).toHaveBeenCalledWith("en")
    expect(cacheUserLanguage).toHaveBeenCalledWith("en", [
      "cookie",
      "localStorage",
    ])
  })

  it("marks the language on screen", () => {
    renderLogin()

    expect(
      screen.getByRole("button", { name: "Español" }).getAttribute("aria-pressed")
    ).toBe("true")
    expect(
      screen.getByRole("button", { name: "English" }).getAttribute("aria-pressed")
    ).toBe("false")
  })
})
