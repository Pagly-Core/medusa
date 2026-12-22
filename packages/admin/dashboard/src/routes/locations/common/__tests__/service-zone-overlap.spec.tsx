// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { ReactNode } from "react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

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
      { Trigger: Pass, Content: () => null }
    ),
    useStackedModal: () => ({ setIsOpen: vi.fn(), getIsOpen: () => false }),
    useRouteModal: () => ({ handleSuccess: vi.fn() }),
  }
})
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<object>()),
  useQuery: () => ({ data: [], isPending: false }),
}))
vi.mock("../../../../hooks/api/fulfillment-sets", () => ({
  useCreateFulfillmentSetServiceZone: () => ({ mutateAsync: mocks.create, isPending: false }),
  useUpdateFulfillmentSetServiceZone: () => ({ mutateAsync: mocks.update, isPending: false }),
}))

import { EditServiceZoneAreasForm } from "../../location-service-zone-manage-areas/components/edit-region-areas-form"

const uruguay = [{ id: "geo_1", type: "country", country_code: "uy" }]
const action = "stockLocations.serviceZones.manageAreas.action"

afterEach(() => {
  cleanup()
  mocks.update.mockReset()
})

describe("a zone with no area", () => {
  it("asks for one, back at where areas are chosen", async () => {
    const zone = { id: "serzo_1", name: "Interior", geo_zones: [] } as any
    render(
      <EditServiceZoneAreasForm fulfillmentSetId="fuset_1" locationId="sloc_1" zone={zone} otherZones={[]} />,
      { wrapper: MemoryRouter }
    )

    fireEvent.click(screen.getByRole("button", { name: "actions.save" }))

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: action }))
    )
    expect(mocks.update).not.toHaveBeenCalled()
  })
})

describe("a zone that takes an area of another one", () => {
  it("goes back to the areas, where it says which, and saves nothing", async () => {
    // Nothing overlapped when the form opened; the area was taken meanwhile.
    const zone = { id: "serzo_1", name: "Interior", geo_zones: [...uruguay] } as any
    const props = { fulfillmentSetId: "fuset_1", locationId: "sloc_1", zone }
    const { rerender } = render(<EditServiceZoneAreasForm {...props} otherZones={[]} />, {
      wrapper: MemoryRouter,
    })
    rerender(
      <EditServiceZoneAreasForm
        {...props}
        zone={{ ...zone, geo_zones: [] }}
        otherZones={[{ id: "serzo_2", name: "Montevideo", geo_zones: uruguay }] as any}
      />
    )

    const save = screen.getByRole("button", { name: "actions.save" })
    expect(screen.getByText("stockLocations.serviceZones.manageAreas.inOtherZone")).toBeTruthy()
    fireEvent.click(save)

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: action }))
    )
    expect(mocks.update).not.toHaveBeenCalled()
  })
})
