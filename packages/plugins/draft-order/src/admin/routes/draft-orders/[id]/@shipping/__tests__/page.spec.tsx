// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import {
  mugItem,
  pageText,
  shippingOption,
} from "../../../../../__tests__/fixtures/one-version-items"
import { inSpanish } from "../../../../../__tests__/fixtures/i18n"
import { openActionMenu } from "../../../../../__tests__/fixtures/menus"
import Shipping from "../page"

const state = vi.hoisted(() => ({
  order: {} as Record<string, unknown>,
  shippingMethods: [] as unknown[],
  shippingOptions: [] as unknown[],
}))

const update = vi.hoisted(() => vi.fn((_input: unknown) => Promise.resolve()))
const add = vi.hoisted(() => vi.fn((_input: unknown) => Promise.resolve()))

const mutation = vi.hoisted(() => () => ({
  mutateAsync: () => Promise.resolve(),
  isPending: false,
}))

vi.mock("../../../../../components/modals", async () =>
  (await import("../../../../../__tests__/fixtures/modals")).modalsMock()
)

vi.mock("../../../../../hooks/api/draft-orders", () => ({
  useDraftOrderAddShippingMethod: () => ({ mutateAsync: add, isPending: false }),
  useDraftOrderConfirmEdit: mutation,
  useDraftOrderRemoveActionShippingMethod: mutation,
  useDraftOrderRemoveShippingMethod: mutation,
  useDraftOrderRequestEdit: mutation,
  useDraftOrderUpdateShippingMethod: () => ({ mutateAsync: update, isPending: false }),
}))

vi.mock("../../../../../hooks/api/orders", async () => {
  const { draftOrder } = await import(
    "../../../../../__tests__/fixtures/one-version-items"
  )

  return {
    useOrder: () => ({
      order: draftOrder(state.order),
      isPending: false,
      isError: false,
    }),
    useOrderPreview: () => ({
      order: draftOrder({ ...state.order, shipping_methods: state.shippingMethods }),
      isPending: false,
      isError: false,
    }),
  }
})

vi.mock("../../../../../hooks/api/shipping-options", () => ({
  useShippingOptions: () => ({ shipping_options: state.shippingOptions }),
}))

vi.mock("../../../../../hooks/common/use-combobox-data", () => ({
  useComboboxData: ({ queryKey: [key] }: { queryKey: string[] }) => ({
    options:
      key === "locations"
        ? [
            { value: "sloc_1", label: "Depósito Centro" },
            { value: "sloc_2", label: "Depósito Norte" },
          ]
        : [
            { value: "so_moto", label: "Envío Montevideo — moto" },
            { value: "so_interior", label: "Envío al interior" },
          ],
    searchValue: "",
    onSearchValueChange: () => {},
    fetchNextPage: () => {},
    isFetchingNextPage: false,
    disabled: false,
  }),
}))

vi.mock("../../../../../lib/queries/sdk", () => ({ sdk: {} }))

vi.mock("../../../../../hooks/order-edits/use-cancel-order-edit", () => ({
  useCancelOrderEdit: () => ({ onCancel: () => {} }),
}))

vi.mock("../../../../../hooks/order-edits/use-initiate-order-edit", () => ({
  useInitiateOrderEdit: () => {},
}))

beforeAll(() => {
  // jsdom has no IntersectionObserver; the comboboxes watch their last option.
  globalThis.IntersectionObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver
})

afterEach(() => {
  cleanup()
  update.mockClear()
  add.mockClear()
  state.order = {}
  state.shippingMethods = []
  state.shippingOptions = []
})

const renderShipping = () =>
  render(
    <MemoryRouter>
      <TooltipProvider>
        <Shipping />
      </TooltipProvider>
    </MemoryRouter>
  )

/** Opens the shipping profile's row to list its items. */
const expandProfile = () => {
  const [trigger] = screen
    .getAllByRole("button")
    .filter((button) => button.getAttribute("aria-expanded") === "false")
  fireEvent.click(trigger)
}

const shipWithMoto = () => {
  state.shippingMethods = [
    {
      id: "sm_moto",
      shipping_option_id: shippingOption.id,
      amount: 180,
      actions: [],
    },
  ]
  state.shippingOptions = [shippingOption]
}

describe("Edit shipping", () => {
  it("lists a product's one version by the product alone", () => {
    renderShipping()
    expandProfile()

    expect(screen.getByText("Taza de cerámica hecha a mano")).toBeTruthy()
    expect(screen.getByText("Remera (M / Negro)")).toBeTruthy()
    expect(pageText()).not.toContain("Default variant")
  })

  it("leaves out the default option's value", () => {
    renderShipping()
    expandProfile()

    expect(screen.getByText("M · Negro")).toBeTruthy()
    expect(pageText()).not.toContain("Default option value")
  })

  it("lists the items on the badge's tooltip without the default title", async () => {
    shipWithMoto()
    renderShipping()

    fireEvent.focusIn(screen.getByText(/3x items/))
    const tooltip = await screen.findByRole("tooltip")

    expect(
      within(tooltip).getByText("2x Taza de cerámica hecha a mano")
    ).toBeTruthy()
    expect(within(tooltip).getByText("1x Remera (M / Negro)")).toBeTruthy()
  })

  // Pagly-Core/pagly-app#256: with no product that has a shipping profile, the
  // dialog showed only its table header, with no word of why.
  it("says nothing in the order ships when no product has a shipping profile", () => {
    state.order = {
      items: [
        { ...mugItem, variant: { ...mugItem.variant, product: { ...mugItem.variant.product, shipping_profile: null } } },
      ],
    }
    renderShipping()

    expect(screen.getByText("Nothing in this order ships: none of its products has a shipping profile.")).toBeTruthy()
  })

  it("shows the items to ship without the default title", () => {
    renderShipping()

    fireEvent.click(screen.getByRole("button", { name: "Add shipping option" }))

    expect(screen.getByText("Items to ship")).toBeTruthy()
    expect(screen.getByText("Taza de cerámica hecha a mano")).toBeTruthy()
    expect(screen.getByText("(M / Negro)")).toBeTruthy()
    expect(pageText()).not.toContain("Default variant")
  })
})

describe("The price of a way to ship", () => {
  const editMoto = () => {
    shipWithMoto()
    renderShipping()
    openActionMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit shipping option" }))
  }
  const addOne = () => {
    renderShipping()
    fireEvent.click(screen.getByRole("button", { name: "Add shipping option" }))
  }
  const price = () => screen.getByRole<HTMLInputElement>("textbox")
  const type = (value: string) => fireEvent.change(price(), { target: { value } })
  /** Chooses it in the location's field, the first, or the way to ship's. */
  const choose = async (field: 0 | 1, name: string) => {
    fireEvent.focus(screen.getAllByRole("combobox")[field])
    fireEvent.click(await screen.findByRole("option", { name }))
  }
  const save = async (button: string, sent: typeof update) => {
    fireEvent.click(screen.getByRole("button", { name: button }))
    await vi.waitFor(() => expect(sent).toHaveBeenCalled())
    return sent.mock.calls[0][0]
  }

  it("is the new one's own when another is chosen, not the one before's", async () => {
    editMoto()
    expect(price().value).toBe("180")
    await choose(1, "Envío al interior")

    expect(price().value).toBe("")
    expect(await save("Update", update)).toEqual({
      method_id: "sm_moto",
      shipping_option_id: "so_interior",
      custom_amount: undefined,
    })
  })

  it("is the new one's own when one is chosen at another location", async () => {
    editMoto()
    await choose(0, "Depósito Norte")
    expect(price().value).toBe("")
    await choose(1, "Envío al interior")

    expect(await save("Update", update)).toMatchObject({
      shipping_option_id: "so_interior",
      custom_amount: undefined,
    })
  })

  it("is the one typed after it is chosen, until another is", async () => {
    editMoto()
    await choose(1, "Envío al interior")
    type("250")
    await choose(1, "Envío al interior")
    expect(price().value).toBe("250")
    await choose(1, "Envío Montevideo — moto")
    await choose(1, "Envío al interior")
    expect(price().value).toBe("")
    type("0")

    expect(await save("Update", update)).toMatchObject({
      shipping_option_id: "so_interior",
      custom_amount: 0,
    })
  })

  it("is the draft's again when its own way to ship is chosen back", async () => {
    editMoto()
    await choose(1, "Envío al interior")
    await choose(1, "Envío Montevideo — moto")
    expect(price().value).toBe("180")

    await choose(0, "Depósito Norte")
    await choose(0, "Depósito Centro")
    await choose(1, "Envío Montevideo — moto")
    expect(price().value).toBe("180")
    fireEvent.click(screen.getByRole("button", { name: "Update" }))
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(update).not.toHaveBeenCalled()
  })

  it("is the one typed for the same way to ship", async () => {
    editMoto()
    type("90")

    expect(await save("Update", update)).toMatchObject({
      shipping_option_id: "so_moto",
      custom_amount: 90,
    })
  })

  it("is the one typed before choosing the first", async () => {
    addOne()
    await choose(0, "Depósito Centro")
    type("90")
    await choose(1, "Envío al interior")

    expect(await save("Add", add)).toEqual({
      shipping_option_id: "so_interior",
      custom_amount: 90,
    })
  })
})

describe("Edit shipping in Spanish", () => {
  inSpanish()

  it("labels the shipping form", () => {
    renderShipping()

    expect(screen.getByText("Envío")).toBeTruthy()
    expect(
      screen.getByText(
        "Elegí qué métodos de envío usar para los artículos del pedido."
      )
    ).toBeTruthy()
    expect(screen.getByText("Perfil de envío")).toBeTruthy()
    expect(screen.getByText("Acción")).toBeTruthy()
    expect(screen.getByText("2 artículos")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Guardar" })).toBeTruthy()
  })

  it("labels the form that adds a shipping option", () => {
    renderShipping()
    fireEvent.click(
      screen.getByRole("button", { name: "Agregar opción de envío" })
    )

    expect(
      screen.getByText(
        "Agregá un método de envío para el perfil de envío elegido. Abajo ves los artículos que se envían con este método."
      )
    ).toBeTruthy()
    expect(screen.getByText("Ubicación")).toBeTruthy()
    expect(
      screen.getByText("Elegí desde dónde enviar los artículos.")
    ).toBeTruthy()
    expect(screen.getByText("Opción de envío")).toBeTruthy()
    expect(screen.getByText("Elegí la opción de envío a usar.")).toBeTruthy()
    expect(screen.getByText("Monto personalizado")).toBeTruthy()
    expect(screen.getByText("Artículos a enviar")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Agregar" })).toBeTruthy()
  })

  it("counts a shipped profile's units and names its actions", () => {
    shipWithMoto()
    renderShipping()

    expect(screen.getByText("3 artículos")).toBeTruthy()
    openActionMenu()
    expect(
      screen.getByRole("menuitem", { name: "Editar opción de envío" })
    ).toBeTruthy()
    expect(
      screen.getByRole("menuitem", { name: "Quitar opción de envío" })
    ).toBeTruthy()
  })
})
