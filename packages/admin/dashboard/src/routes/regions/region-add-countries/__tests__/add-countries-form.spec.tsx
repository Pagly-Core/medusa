// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ update: vi.fn(), pick: (_: Record<string, boolean>) => {} }))

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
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
vi.mock("../../../../hooks/api/regions", () => ({
  useUpdateRegion: () => ({ mutateAsync: mocks.update, isPending: false }),
}))
vi.mock("../../common/hooks/use-countries", () => ({ useCountries: () => ({ countries: [], count: 0 }) }))
vi.mock("../../common/hooks/use-country-table-columns", () => ({ useCountryTableColumns: () => [] }))
vi.mock("../../common/hooks/use-country-table-query", () => ({
  useCountryTableQuery: () => ({ searchParams: {}, raw: {} }),
}))
vi.mock("../../../../hooks/use-data-table", () => ({
  useDataTable: ({ rowSelection }: any) => {
    mocks.pick = rowSelection.updater
    return { table: {} }
  },
}))
vi.mock("../../../../components/table/data-table", () => ({ _DataTable: () => null }))

import { AddCountriesForm } from "../components/add-countries-form"

afterEach(cleanup)

describe("adding countries to a region", () => {
  it("says to pick one, until there is one", async () => {
    render(<AddCountriesForm region={{ id: "reg_1", countries: [{ iso_2: "uy" }] } as any} />)
    const add = screen.getByRole("button", { name: "actions.add" })

    fireEvent.click(add)
    expect(await screen.findByRole("alert")).toBeTruthy()
    expect(mocks.update).not.toHaveBeenCalled()

    act(() => mocks.pick({ ar: true }))
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
    fireEvent.click(add)
    await waitFor(() => expect(mocks.update).toHaveBeenCalled())
    expect(mocks.update.mock.calls[0][0]).toEqual({ countries: ["uy", "ar"] })
  })
})
