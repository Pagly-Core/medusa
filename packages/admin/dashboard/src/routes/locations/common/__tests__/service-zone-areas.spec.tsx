// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { ReactNode } from "react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as any

const mocks = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn() }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("../../../../components/modals", async () => {
  const { FormProvider } = await import("react-hook-form")
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  const modal = {
    Form: ({ form, children }: { form: any; children?: ReactNode }) => (
      <FormProvider {...form}>{children}</FormProvider>
    ),
    Header: () => null,
    Body: Pass,
    Footer: Pass,
    Close: Pass,
  }

  return {
    RouteFocusModal: Object.assign(Pass, modal),
    StackedFocusModal: Object.assign(
      ({ children }: { children?: ReactNode }) => <>{children}</>,
      { Trigger: Pass, Content: Pass, Header: () => null, Body: Pass, Footer: Pass, Close: () => null }
    ),
    useStackedModal: () => ({ setIsOpen: vi.fn(), getIsOpen: () => false }),
    useRouteModal: () => ({ handleSuccess: vi.fn() }),
  }
})
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<object>()),
  useQuery: () => ({ data: ["uy"], isPending: false }),
}))
vi.mock("../../../../hooks/api/fulfillment-sets", () => ({
  useCreateFulfillmentSetServiceZone: () => ({ mutateAsync: mocks.create, isPending: false }),
  useUpdateFulfillmentSetServiceZone: () => ({ mutateAsync: mocks.update, isPending: false }),
}))

import { EditServiceZoneAreasForm } from "../../location-service-zone-manage-areas/components/edit-region-areas-form"

afterEach(() => {
  cleanup()
  mocks.update.mockReset()
})

describe("a zone asked for an area", () => {
  it("stops asking once one is chosen, with no second press", async () => {
    const zone = { id: "serzo_1", name: "Interior", geo_zones: [] } as any
    const { container } = render(
      <EditServiceZoneAreasForm fulfillmentSetId="fuset_1" locationId="sloc_1" zone={zone} otherZones={[]} />,
      { wrapper: MemoryRouter }
    )
    // The areas' own Guardar comes with them, on top of the form's.
    const [areas, form] = (() => {
      const saves = screen.getAllByRole("button", { name: "actions.save" })
      return [saves.find((one) => one.getAttribute("type") === "button")!, saves.find((one) => one.getAttribute("type") !== "button")!]
    })()
    const asked = () => container.querySelector("[id$='-form-item-message']")

    fireEvent.click(form)
    await waitFor(() => expect(asked()).toBeTruthy())

    fireEvent.click(screen.getByRole("checkbox", { name: "Uruguay" }))
    fireEvent.click(areas)
    await waitFor(() => expect(asked()).toBeNull())
    expect(mocks.update).not.toHaveBeenCalled()
  })
})
