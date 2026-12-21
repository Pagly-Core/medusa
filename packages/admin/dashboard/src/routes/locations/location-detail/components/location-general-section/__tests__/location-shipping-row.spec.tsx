// @vitest-environment jsdom
// Pagly: a location's shipping is set on the Envíos page (zones, prices,
// carriers, pickup), so the location shows one row that leads there instead
// of its own shipping and pickup cards (PAGLY-CORE-DIVERGENCE.md).
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { TooltipProvider } from "@medusajs/ui"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import en from "../../../../../../i18n/translations/en.json"
import es from "../../../../../../i18n/translations/es.json"
import { LocationHeaderMenu } from "../../location-header-menu"
import { LocationGeneralSection } from "../location-general-section"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
const { toasts } = vi.hoisted(() => ({ toasts: [] as string[] }))
vi.mock("@medusajs/ui", async (original) => ({
  ...(await original<typeof import("@medusajs/ui")>()),
  usePrompt: () => () => Promise.resolve(true),
  toast: {
    success: (message: string) => toasts.push(message),
    error: () => undefined,
  },
}))
vi.mock("../../../../../../hooks/api/stock-locations", () => ({
  useDeleteStockLocation: () => ({
    mutateAsync: (_: unknown, { onSuccess }: { onSuccess: () => void }) =>
      Promise.resolve(onSuccess()),
    isPending: false,
  }),
}))

const LOCATION = {
  id: "sloc_1",
  name: "Depósito",
  address: {
    address_1: "Cerro Largo 1062",
    city: "Montevideo",
    country_code: "uy",
  },
  fulfillment_sets: [
    {
      id: "fuset_ship",
      type: "shipping",
      name: "Shipping",
      service_zones: [
        {
          id: "serzo_uy",
          name: "Uruguay",
          geo_zones: [],
          shipping_options: [],
        },
      ],
    },
    { id: "fuset_pickup", type: "pickup", name: "Pickup", service_zones: [] },
  ],
}

afterEach(() => cleanup())

const renderSection = () =>
  render(
    <MemoryRouter>
      <TooltipProvider>
        <LocationGeneralSection location={LOCATION as never} />
      </TooltipProvider>
    </MemoryRouter>
  )

describe("a location's shipping", () => {
  it("is one row that leads to Envíos, with no shipping or pickup cards of its own", () => {
    const { container } = renderSection()
    // The name is the page header's now (location-detail.tsx), not a card's.
    expect(screen.queryByText("Depósito")).toBeNull()
    const link = screen.getByRole("link", {
      name: "stockLocations.shippingRow.action",
    })
    expect(link.getAttribute("href")).toBe("/settings/envios")
    expect(
      screen.getByText("stockLocations.shippingRow.description")
    ).toBeTruthy()
    expect(container.querySelector("[data-fulfillment-set]")).toBeNull()
    expect(screen.queryByText("Uruguay")).toBeNull()
  })

  it("says so in Spanish and English", () => {
    const row = (catalog: unknown) =>
      (catalog as { stockLocations: { shippingRow: Record<string, string> } })
        .stockLocations.shippingRow
    expect(row(es)).toEqual({
      title: "Envíos",
      description:
        "Las zonas, los precios, los transportistas y el retiro de esta ubicación se configuran en Envíos.",
      action: "Ir a Envíos",
    })
    expect(row(en)).toEqual({
      title: "Shipping",
      description:
        "Zones, prices, carriers and pickup for this location are set in Shipping.",
      action: "Go to Shipping",
    })
  })

  it("says a deleted location was deleted, not created", async () => {
    toasts.length = 0
    // The delete lives in the location's menu, drawn in the page header.
    render(
      <MemoryRouter>
        <TooltipProvider>
          <LocationHeaderMenu location={LOCATION as never} />
        </TooltipProvider>
      </MemoryRouter>
    )
    fireEvent.pointerDown(screen.getByRole("button"), {
      button: 0,
      ctrlKey: false,
    })
    fireEvent.click(await screen.findByText("actions.delete"))
    await waitFor(() =>
      expect(toasts).toEqual(["stockLocations.delete.successToast"])
    )
  })
})
