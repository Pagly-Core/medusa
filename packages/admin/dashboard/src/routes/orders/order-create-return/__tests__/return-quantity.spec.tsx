// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { ReactNode } from "react"
import { afterEach, expect, it, vi } from "vitest"

const updateItem = vi.hoisted(() => vi.fn(async () => ({})))
const confirm = vi.hoisted(() => vi.fn())
const prompt = vi.hoisted(() => vi.fn(async () => true))

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
)
vi.mock("@medusajs/ui", async (original) => ({
  ...(await original<object>()),
  usePrompt: () => prompt,
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "es" } }),
}))
vi.mock("../../../../components/modals", async () => {
  const { FormProvider } = await import("react-hook-form")
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  const None = () => null

  return {
    RouteFocusModal: Object.assign(Pass, {
      Form: ({ form, children }: { form: any; children?: ReactNode }) => (
        <FormProvider {...form}>{children}</FormProvider>
      ),
      Header: None,
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    }),
    StackedFocusModal: Object.assign(None, {}),
    useRouteModal: () => ({ handleSuccess: vi.fn() }),
    useStackedModal: () => ({ setIsOpen: vi.fn() }),
  }
})
vi.mock("../../../../components/inputs/combobox", () => ({
  Combobox: () => null,
}))
vi.mock("../../../../hooks/api/shipping-options", () => ({
  useShippingOptions: () => ({}),
}))
vi.mock("../../../../hooks/api/stock-locations", () => ({
  useStockLocations: () => ({}),
}))
vi.mock("../../../../lib/client", () => ({ sdk: {} }))
vi.mock("../components/add-return-items-table", () => ({
  AddReturnItemsTable: () => null,
}))
vi.mock("../../../../hooks/api/returns", () => {
  const mutation = (fn: any) => () => ({ mutateAsync: fn, isPending: false })

  return {
    useConfirmReturnRequest: mutation(confirm),
    useUpdateReturnItem: mutation(updateItem),
    useCancelReturnRequest: mutation(vi.fn()),
    useUpdateReturn: mutation(vi.fn()),
    useAddReturnShipping: mutation(vi.fn()),
    useUpdateReturnShipping: mutation(vi.fn()),
    useDeleteReturnShipping: mutation(vi.fn()),
    useAddReturnItem: mutation(vi.fn()),
    useRemoveReturnItem: mutation(vi.fn()),
  }
})

import { ReturnCreateForm } from "../components/return-create-form/return-create-form"

const order = {
  id: "order_1",
  currency_code: "uyu",
  items: [{ id: "mug", title: "Mug", quantity: 4 }],
}
const asked = (quantity: number) => ({
  items: [
    {
      id: "mug",
      total: 100,
      return_requested_total: 100,
      detail: { return_requested_quantity: quantity },
      actions: [{ id: "act_1", action: "RETURN_ITEM", return_id: "ret_1" }],
    },
  ],
  shipping_methods: [],
  summary: { pending_difference: 0 },
  return_requested_total: 100,
})
const form = (quantity: number) => (
  <ReturnCreateForm
    order={order as any}
    activeReturn={{ id: "ret_1", location_id: "" } as any}
    preview={asked(quantity) as any}
  />
)

afterEach(cleanup)

// The 2 of "25" is sent as it is typed: the order comes back with 2, and the
// return would be made for a quantity nobody asked for.
it("keeps a quantity that is too many when the order is read again", async () => {
  const { rerender } = render(form(1))
  await screen.findByDisplayValue("1")
  // The form gets its first values a moment later, and draws the line again.
  await new Promise((resolve) => setTimeout(resolve, 20))
  const field = screen.getByDisplayValue("1")
  fireEvent.focus(field)
  fireEvent.change(field, { target: { value: "2" } })
  await waitFor(() => expect(updateItem).toHaveBeenCalledTimes(1))
  fireEvent.change(field, { target: { value: "25" } })
  rerender(form(2))
  await new Promise((resolve) => setTimeout(resolve, 20))

  expect(screen.getByDisplayValue("25")).toBeTruthy()
  fireEvent.submit(document.querySelector("form")!)
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(updateItem).toHaveBeenCalledTimes(1)
  expect(prompt).not.toHaveBeenCalled()
  expect(confirm).not.toHaveBeenCalled()

  const wrong = screen.getByDisplayValue("25")
  fireEvent.change(wrong, { target: { value: "3" } })
  rerender(form(3))
  fireEvent.submit(document.querySelector("form")!)
  await waitFor(() => expect(confirm).toHaveBeenCalled())
})
