// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { useEffect } from "react"
import { FormProvider } from "react-hook-form"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import { makeStore } from "../../../../__fixtures__/store"
import { EditStoreForm, StoreEditPartProps } from "../edit-store-form"

vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>
  globals.__BACKEND_URL__ = "http://localhost:9000"
  globals.__AUTH_TYPE__ = "session"
  globals.__JWT_TOKEN_STORAGE_KEY__ = ""
  globals.__STOREFRONT_URL__ = ""
  globals.__BASE__ = "/"
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "es" } }),
}))

const drawer = vi.hoisted(() => ({ handleSuccess: vi.fn(), form: null as any }))

vi.mock("../../../../../../components/modals", async () => {
  const { createElement, Fragment } = await import("react")
  const pass = ({ children }: any) => createElement(Fragment, null, children)
  const RouteDrawer = Object.assign(pass, {
    Form: ({ form, children }: any) => {
      drawer.form = form
      return createElement(FormProvider, form, children)
    },
    Body: pass,
    Footer: pass,
    Close: pass,
  })
  return {
    RouteDrawer,
    useRouteModal: () => ({ handleSuccess: drawer.handleSuccess }),
  }
})

vi.mock("../../../../../../hooks/use-combobox-data", () => ({
  useComboboxData: () => ({
    options: [],
    searchValue: "",
    onSearchValueChange: () => {},
    disabled: false,
  }),
}))

vi.mock("../../../../../../components/inputs/combobox", () => ({
  Combobox: () => <div />,
}))

const update = vi.hoisted(() => ({ calls: [] as unknown[] }))

vi.mock("../../../../../../hooks/api/store", () => ({
  useUpdateStore: () => ({
    isPending: false,
    mutateAsync: async (body: unknown, opts?: { onSuccess?: () => void }) => {
      update.calls.push(body)
      opts?.onSuccess?.()
    },
  }),
}))

const parts = vi.hoisted(() => ({ current: {} as Record<string, any[]> }))

vi.mock("../../../../../../providers/extension-provider", () => ({
  useExtension: () => ({
    getWidgets: (zone: string) => parts.current[zone] ?? [],
  }),
}))

afterEach(() => {
  cleanup()
  parts.current = {}
  update.calls = []
  drawer.handleSuccess.mockReset()
})

const renderForm = () =>
  render(
    <MemoryRouter>
      <TooltipProvider>
        <EditStoreForm store={makeStore()} />
      </TooltipProvider>
    </MemoryRouter>
  )

/** A plugin part that saves with `save` when the drawer's Guardar is pressed. */
const partSaving = (save: () => Promise<boolean | void>, seen?: string[]) =>
  function Part({ data, register }: StoreEditPartProps) {
    seen?.push(data.id)
    useEffect(() => register(save), [register])
    return <div data-testid="language-fields" />
  }

const submit = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "actions.save" }))
  })
}

describe("EditStoreForm with the plugin's Tienda fields", () => {
  it("draws the fields placed in store.edit.general, with the store", () => {
    const seen: string[] = []
    parts.current = {
      "store.edit.general": [partSaving(async () => {}, seen)],
    }

    renderForm()

    expect(screen.getByTestId("language-fields")).toBeTruthy()
    expect(seen[0]).toBe("store_1")
  })

  it("saves the parts and the store with one Guardar, then closes", async () => {
    const save = vi.fn(async () => {})
    parts.current = { "store.edit.general": [partSaving(save)] }

    renderForm()
    await submit()

    await waitFor(() => expect(drawer.handleSuccess).toHaveBeenCalled())
    expect(save).toHaveBeenCalledTimes(1)
    expect(update.calls).toHaveLength(1)
  })

  it("stays open, saving nothing of the store, when a part says no", async () => {
    parts.current = {
      "store.edit.general": [partSaving(async () => false)],
    }

    renderForm()
    await submit()

    expect(update.calls).toHaveLength(0)
    expect(drawer.handleSuccess).not.toHaveBeenCalled()
  })

  it("forgets a part's save once it leaves", async () => {
    const save = vi.fn(async () => {})
    parts.current = { "store.edit.general": [partSaving(save)] }

    const view = renderForm()
    parts.current = {}
    view.rerender(
      <MemoryRouter>
        <TooltipProvider>
          <EditStoreForm store={makeStore()} />
        </TooltipProvider>
      </MemoryRouter>
    )
    await submit()

    expect(save).not.toHaveBeenCalled()
    await waitFor(() => expect(drawer.handleSuccess).toHaveBeenCalled())
  })

  it("reads as changed once a part changes, so closing asks first, and sends no marker", async () => {
    parts.current = {
      "store.edit.general": [
        function Part({ markDirty }: StoreEditPartProps) {
          return (
            <button type="button" onClick={markDirty}>
              change
            </button>
          )
        },
      ],
    }

    renderForm()
    expect(drawer.form.formState.isDirty).toBe(false)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "change" }))
    })
    expect(drawer.form.formState.isDirty).toBe(true)

    await submit()
    await waitFor(() => expect(update.calls).toHaveLength(1))
    expect(update.calls[0]).not.toHaveProperty("parts_changed")
  })
})
