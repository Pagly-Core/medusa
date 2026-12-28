// @vitest-environment jsdom
import { I18nProvider } from "@medusajs/ui"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ update: vi.fn() }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "es" } }),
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
    useRouteModal: () => ({ handleSuccess: vi.fn() }),
  }
})
vi.mock("../../../../hooks/api/campaigns", () => ({
  useUpdateCampaign: () => ({ mutateAsync: mocks.update, isPending: false }),
}))

import { EditCampaignBudgetForm } from "../components/edit-campaign-budget-form"

const open = (type: "spend" | "usage", limit = 500) => {
  const campaign = {
    id: "camp_1",
    budget: { type, limit, currency_code: "uyu" },
  } as any
  render(
    <I18nProvider locale="es">
      <EditCampaignBudgetForm campaign={campaign} />
    </I18nProvider>
  )
  const input = screen.getByLabelText<HTMLInputElement>(
    "campaigns.budget.fields.limit"
  )
  const save = screen.getByRole("button", { name: "actions.save" })

  return {
    input,
    type: (text: string) =>
      fireEvent.change(input, { target: { value: text } }),
    save: () => fireEvent.click(save),
    saveByKeyboard: () =>
      fireEvent.keyDown(input, { key: "Enter", ctrlKey: true }),
  }
}

const saved = () => mocks.update.mock.lastCall?.[0]?.budget?.limit

afterEach(() => {
  cleanup()
  mocks.update.mockReset().mockResolvedValue(undefined)
})

describe("a campaign's budget", () => {
  it.each([
    ["1000,50", 1000.5],
    ["1.000", 1000],
    ["1,000.50", 1000.5],
    [",5", 0.5],
  ])("%s is saved as %d", async (text, limit) => {
    const { type, save } = open("spend")
    type(text)
    save()

    await waitFor(() => expect(mocks.update).toHaveBeenCalled())
    expect(saved()).toBe(limit)
  })

  it("can be a number of uses", async () => {
    const { type, save } = open("usage")
    type("1.000")
    save()

    await waitFor(() => expect(mocks.update).toHaveBeenCalled())
    expect(saved()).toBe(1000)
  })

  it.each(["save", "saveByKeyboard"] as const)(
    "isn't saved while it can't be read (%s)",
    async (how) => {
      const form = open("spend")
      form.type("0,125")
      form[how]()

      expect(await screen.findByText("Usá hasta 2 decimales.")).toBeTruthy()
      expect(form.input.value).toBe("0,125")
      expect(mocks.update).not.toHaveBeenCalled()

      form.type("0,13")
      form[how]()
      await waitFor(() => expect(saved()).toBe(0.13))
    }
  )
})
