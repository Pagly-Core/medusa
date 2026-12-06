// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import fs from "fs"
import path from "path"
import { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.__BACKEND_URL__ = "http://localhost:9000"
  g.__AUTH_TYPE__ = "session"
  g.__JWT_TOKEN_STORAGE_KEY__ = ""
  g.__STOREFRONT_URL__ = ""

  return {
    update: vi.fn(
      async (
        _body: unknown,
        opts?: { onSuccess?: () => void; onError?: (e: Error) => void }
      ) => {
        opts?.onSuccess?.()
        return {}
      }
    ),
    handleSuccess: vi.fn(),
    toastSuccess: vi.fn(),
  }
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
    i18n: { language: "es" },
  }),
}))

vi.mock("@medusajs/ui", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  toast: { success: mocks.toastSuccess, error: vi.fn() },
}))

vi.mock("../../../../components/modals", async () => {
  const { FormProvider } = await import("react-hook-form")
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>

  return {
    RouteDrawer: Object.assign(Pass, {
      Form: ({ form, children }: { form: any; children?: ReactNode }) => (
        <FormProvider {...form}>{children}</FormProvider>
      ),
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    }),
    useRouteModal: () => ({ handleSuccess: mocks.handleSuccess }),
  }
})

vi.mock("../../../../hooks/api/products", () => ({
  useUpdateProduct: () => ({ mutateAsync: mocks.update, isPending: false }),
}))

vi.mock("../../../../hooks/api/store", () => ({
  useStore: () => ({ store: { name: "Salvajes" } }),
}))

vi.mock("../../../../lib/storefront", () => ({
  useStorefrontHref: () => (p: string) => `https://www.salvajes.com${p}`,
}))

import { makeProduct } from "../../product-detail/__fixtures__/product"
import { ProductSeoForm } from "../components/product-seo-form"

afterEach(() => {
  cleanup()
  mocks.update.mockClear()
  mocks.handleSuccess.mockClear()
  mocks.toastSuccess.mockClear()
})

const renderForm = (over: Record<string, unknown> = {}) =>
  render(<ProductSeoForm product={makeProduct(over)} />)

const titleInput = () =>
  screen.getByLabelText("products.page.search.seoTitle") as HTMLInputElement
const descriptionInput = () =>
  screen.getByLabelText(
    "products.page.search.seoDescription"
  ) as HTMLTextAreaElement

const type = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } })

const save = () =>
  fireEvent.click(screen.getByRole("button", { name: "actions.save" }))

const resultTitle = (product: string) =>
  `products.page.search.titleWithStore ${JSON.stringify({
    product,
    store: "Salvajes",
  })}`

const SEO = {
  title: "Remera de lino hecha en Uruguay",
  description: "Fresca, de corte recto, para todo el verano.",
}

/**
 * Pagly: the drawer behind "Cómo se ve en Google". Two texts for search
 * engines, kept in the product's metadata, with the result as Google would
 * show it on top. A text left blank means the product's own is used.
 */
describe("the product SEO drawer", () => {
  it("starts from the product's SEO texts", () => {
    renderForm({ metadata: { seo: SEO, material_care: "x" } })

    expect(titleInput().value).toBe(SEO.title)
    expect(descriptionInput().value).toBe(SEO.description)
  })

  it("starts empty when the product has none, showing its own texts as placeholders", () => {
    renderForm()

    expect(titleInput().value).toBe("")
    expect(titleInput().placeholder).toBe("Remera lino")
    expect(descriptionInput().value).toBe("")
    expect(descriptionInput().placeholder).toBe("Lino 100 %, corte recto")
  })

  it("uses the description as plain text for the placeholder when there's no subtitle", () => {
    renderForm({ subtitle: null })

    expect(descriptionInput().placeholder).toBe(
      "Remera de lino con cuello redondo."
    )
  })

  it("cuts a long description placeholder where a result does", () => {
    const words = Array.from({ length: 60 }, (_, i) => `palabra${i}`)
    renderForm({ subtitle: null, description: `<p>${words.join(" ")}</p>` })

    const placeholder = descriptionInput().placeholder
    expect(placeholder.endsWith("...")).toBe(true)
    expect(placeholder.length).toBeLessThanOrEqual(158)
  })

  it("counts each text against its limit", () => {
    renderForm({ metadata: { seo: { title: SEO.title } } })

    expect(screen.getByText(`${SEO.title.length}/70`)).toBeTruthy()
    expect(screen.getByText("0/320")).toBeTruthy()

    type(descriptionInput(), "Fresca")
    expect(screen.getByText("6/320")).toBeTruthy()
  })

  it("shows the result as Google would, as you type", () => {
    renderForm()

    expect(screen.getByText(resultTitle("Remera lino"))).toBeTruthy()
    expect(
      screen.getByText("Lino 100 %, corte recto", {
        selector: "[data-part=search-result] *",
      })
    ).toBeTruthy()

    type(titleInput(), SEO.title)
    type(descriptionInput(), SEO.description)

    expect(screen.getByText(resultTitle(SEO.title))).toBeTruthy()
    expect(
      screen.getByText(SEO.description, {
        selector: "[data-part=search-result] *",
      })
    ).toBeTruthy()
  })

  it("saves both texts in the product's metadata, trimmed", async () => {
    renderForm()

    type(titleInput(), `  ${SEO.title} `)
    type(descriptionInput(), `${SEO.description}\n`)
    save()

    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
    expect(mocks.update.mock.calls[0][0]).toEqual({ metadata: { seo: SEO } })
    expect(mocks.handleSuccess).toHaveBeenCalled()
    expect(mocks.toastSuccess).toHaveBeenCalled()
  })

  it("leaves a blank text out, so the product's own is used", async () => {
    renderForm({ metadata: { seo: SEO } })

    type(titleInput(), "  ")
    save()

    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
    expect(mocks.update.mock.calls[0][0]).toEqual({
      metadata: { seo: { description: SEO.description } },
    })
  })

  it("removes the SEO key when both texts are cleared", async () => {
    renderForm({ metadata: { seo: SEO } })

    type(titleInput(), "")
    type(descriptionInput(), "")
    save()

    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
    expect(mocks.update.mock.calls[0][0]).toEqual({ metadata: { seo: "" } })
  })

  it("refuses a title over 70 characters", async () => {
    renderForm()

    type(titleInput(), "a".repeat(71))
    expect(screen.getByText("71/70").className).toContain("text-ui-fg-error")
    save()

    await waitFor(() =>
      expect(titleInput().getAttribute("aria-invalid")).toBe("true")
    )
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it("refuses a description over 320 characters", async () => {
    renderForm()

    type(descriptionInput(), "a".repeat(321))
    expect(screen.getByText("321/320").className).toContain("text-ui-fg-error")
    save()

    await waitFor(() =>
      expect(descriptionInput().getAttribute("aria-invalid")).toBe("true")
    )
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it("takes exactly the limits", async () => {
    renderForm()

    type(titleInput(), "a".repeat(70))
    type(descriptionInput(), "b".repeat(320))
    expect(screen.getByText("70/70").className).not.toContain(
      "text-ui-fg-error"
    )
    save()

    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
  })
})

describe("the product SEO route", () => {
  it("opens under the product as seo", () => {
    const map = fs.readFileSync(
      path.join(
        __dirname,
        "..",
        "..",
        "..",
        "..",
        "dashboard-app",
        "routes",
        "get-route.map.tsx"
      ),
      "utf8"
    )

    expect(map).toMatch(
      /path: "seo",\s*lazy: \(\) =>\s*import\(\s*"\.\.\/\.\.\/routes\/products\/product-seo"\s*\)/
    )
  })
})
