// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useForm } from "react-hook-form"
import { RouterProvider, createMemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

import { RouteModalForm } from "../route-modal-form"

const PROMPT = "general.unsavedChangesTitle"
const onClose = vi.fn()

const Page = ({ blockSearchParams }: { blockSearchParams?: boolean }) => {
  const form = useForm({ defaultValues: { name: "" } })
  return (
    <RouteModalForm
      form={form}
      blockSearchParams={blockSearchParams}
      onClose={onClose}
    >
      <input aria-label="name" {...form.register("name")} />
    </RouteModalForm>
  )
}

const open = (props: { blockSearchParams?: boolean } = {}) => {
  const router = createMemoryRouter(
    [
      { path: "/form", element: <Page {...props} /> },
      { path: "/list", element: <p>list</p> },
    ],
    { initialEntries: ["/form"] }
  )
  render(<RouterProvider router={router} />)
  return router
}

const type = () => userEvent.type(screen.getByLabelText("name"), "Ana")

beforeEach(() => onClose.mockReset())
afterEach(cleanup)

describe("a route modal's form", () => {
  it("is left without asking while nothing was typed", async () => {
    const router = open()
    await act(() => router.navigate("/list"))

    expect(screen.getByText("list")).toBeTruthy()
    expect(screen.queryByText(PROMPT)).toBeNull()
    expect(onClose).toHaveBeenCalledWith(undefined)
  })

  it("asks before what was typed is lost: cancel stays, continue leaves", async () => {
    const router = open()
    await type()
    await act(() => router.navigate("/list"))

    expect(await screen.findByText(PROMPT)).toBeTruthy()
    expect(router.state.location.pathname).toBe("/form")

    await userEvent.click(screen.getByText("actions.cancel"))
    await waitFor(() => expect(screen.queryByText(PROMPT)).toBeNull())
    expect(screen.getByLabelText<HTMLInputElement>("name").value).toBe("Ana")

    await act(() => router.navigate("/list"))
    await userEvent.click(await screen.findByText("actions.continue"))
    expect(await screen.findByText("list")).toBeTruthy()
    expect(onClose).toHaveBeenLastCalledWith(false)
  })

  it("is left without asking once it was saved", async () => {
    const router = open()
    await type()
    await act(() =>
      router.navigate("/list", { state: { isSubmitSuccessful: true } })
    )

    expect(screen.getByText("list")).toBeTruthy()
    expect(onClose).toHaveBeenCalledWith(true)
  })

  it("asks when only the address's parameters change, where it is told to", async () => {
    const free = open()
    await type()
    await act(() => free.navigate("/form?q=1"))
    expect(screen.queryByText(PROMPT)).toBeNull()
    expect(free.state.location.search).toBe("?q=1")
    cleanup()

    const held = open({ blockSearchParams: true })
    await type()
    await act(() => held.navigate("/form?q=1"))
    expect(await screen.findByText(PROMPT)).toBeTruthy()
    expect(held.state.location.search).toBe("")
  })
})
