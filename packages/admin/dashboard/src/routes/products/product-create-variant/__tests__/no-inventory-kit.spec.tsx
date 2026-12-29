// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  Object.assign(globalThis, {
    __BASE__: "/",
    __BACKEND_URL__: "/",
    __STOREFRONT_URL__: "/",
    __AUTH_TYPE__: "session",
    __JWT_TOKEN_STORAGE_KEY__: undefined,
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  })
})

const create = vi.hoisted(() => vi.fn(async (_: Record<string, unknown>) => ({})))

vi.mock("react-i18next", () => {
  const t = (key: string) => key
  const i18n = { language: "es", dir: () => "ltr" }
  return { useTranslation: () => ({ t, i18n }), Trans: () => null, initReactI18next: { type: "3rdParty", init: () => {} } }
})
vi.mock("../../../../hooks/api", () => ({ useRegions: () => ({ regions: [] }) }))
vi.mock("../../../../hooks/api/products", () => ({
  useCreateProductVariant: () => ({ mutateAsync: create, isPending: false }),
}))
vi.mock("../../../../components/modals", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
  return {
    RouteFocusModal: { Form: Pass, Header: Pass, Body: Pass, Footer: Pass },
    RouteDrawer: { Close: Pass },
    useRouteModal: () => ({ handleSuccess: vi.fn() }),
  }
})
vi.mock("../components/create-product-variant-form/pricing-tab", () => ({ default: () => <p>prices</p> }))

import { FormProvider, useForm } from "react-hook-form"
import { CreateProductVariantForm } from "../components/create-product-variant-form"

const Page = () => (
  <FormProvider {...useForm()}>
    <CreateProductVariantForm product={{ id: "prod_1", options: [] } as never} />
  </FormProvider>
)

const draw = () =>
  render(
    <MemoryRouter>
      <TooltipProvider>
        <Page />
      </TooltipProvider>
    </MemoryRouter>
  )

/** Pagly: a new variant has its own stock; what it is made of is not asked here. */
describe("creating a variant", () => {
  beforeEach(() => create.mockClear())
  afterEach(cleanup)

  it("asks whether to track stock, and nothing about a kit", () => {
    draw()
    expect(screen.getByText("products.variant.inventory.manageInventoryLabel")).toBeTruthy()
    expect(screen.queryByText("products.variant.inventory.inventoryKit")).toBeNull()
    expect(screen.getAllByRole("switch")).toHaveLength(2)
  })

  it("saves from the prices step, with no inventory items sent", async () => {
    const { container } = draw()
    fireEvent.change(container.querySelector('input[name="title"]')!, { target: { value: "Rojo" } })
    fireEvent.click(screen.getAllByRole("switch")[0])
    fireEvent.click(screen.getByText("actions.continue"))
    fireEvent.click(await screen.findByText("actions.save"))

    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    expect(create.mock.calls[0][0]).toMatchObject({ title: "Rojo", manage_inventory: true })
    expect(create.mock.calls[0][0]).not.toHaveProperty("inventory_items")
  })
})
