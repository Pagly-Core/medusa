// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { ReactNode } from "react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import { AddCampaignPromotionsForm } from "../components"

/**
 * Pagly: an offer's promotion is managed from its offer, and the storefront
 * plugin refuses to put one in a campaign, so the table doesn't list them.
 */

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

// The status column reads its words when it loads.
vi.mock("../../../../components/utilities/i18n", () => ({
  i18n: { t: (key: string) => key },
}))

vi.mock("../../../../components/modals", async () => {
  const { FormProvider } = await import("react-hook-form")
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>

  return {
    RouteFocusModal: Object.assign(Pass, {
      Form: ({ form, children }: { form: any; children?: ReactNode }) => (
        <FormProvider {...form}>{children}</FormProvider>
      ),
      Header: Pass,
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    }),
    useRouteModal: () => ({ handleSuccess: vi.fn() }),
  }
})

vi.mock("../../../../components/table/data-table", () => ({
  _DataTable: ({ table, count }: { table: any; count?: number }) => (
    <>
      <ul>
        {table.getRowModel().rows.map((row: any) => (
          <li key={row.id}>{row.original.code}</li>
        ))}
      </ul>
      <output>{count}</output>
    </>
  ),
}))

vi.mock("../../../../hooks/api/campaigns", () => ({
  useAddOrRemoveCampaignPromotions: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
}))

// Answers the `type` filter as the API does: one type or several, or every
// promotion without it.
vi.mock("../../../../hooks/api/promotions", () => ({
  usePromotions: ({ type }: { type?: string | string[] }) => {
    const promotions = ["standard", "buyget", "bank", "offer"]
      .filter((each) => !type || [type].flat().includes(each))
      .map((each) => ({
        id: `promo_${each}`,
        code: each.toUpperCase(),
        type: each,
      }))

    return { promotions, count: promotions.length, isPending: false }
  },
}))

afterEach(() => {
  cleanup()
})

describe("add promotions to a campaign", () => {
  it("lists every promotion but the offers' own, and counts those", () => {
    render(
      <MemoryRouter>
        <AddCampaignPromotionsForm campaign={{ id: "procamp_1" } as any} />
      </MemoryRouter>
    )

    expect(
      screen.getAllByRole("listitem").map((row) => row.textContent)
    ).toEqual(["STANDARD", "BUYGET", "BANK"])
    expect(screen.getByRole("status").textContent).toBe("3")
  })
})
