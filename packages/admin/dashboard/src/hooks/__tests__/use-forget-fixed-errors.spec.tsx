// @vitest-environment jsdom
import { zodResolver } from "@hookform/resolvers/zod"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useForm } from "react-hook-form"
import { afterEach, describe, expect, it } from "vitest"
import { z } from "zod"

import { useForgetFixedErrors } from "../use-forget-fixed-errors"

const Schema = z.object({
  title: z.string().min(1, "title missing"),
  sku: z.string().min(1, "sku missing"),
})

const Steps = () => {
  const form = useForm({ defaultValues: { title: "", sku: "" }, resolver: zodResolver(Schema) })
  useForgetFixedErrors(form)
  const { errors } = form.formState

  return (
    <form>
      <input aria-label="title" {...form.register("title")} />
      <input aria-label="sku" {...form.register("sku")} />
      <button type="button" onClick={() => form.trigger(undefined, { shouldFocus: true })}>
        Continue
      </button>
      <p>{errors.title?.message}</p>
      <p>{errors.sku?.message}</p>
    </form>
  )
}

afterEach(cleanup)

describe("a step checked before the form is sent", () => {
  it("drops a field's error once it changes, and only that one", async () => {
    render(<Steps />)
    fireEvent.click(screen.getByRole("button", { name: "Continue" }))

    await screen.findByText("title missing")
    expect(document.activeElement).toBe(screen.getByLabelText("title"))

    fireEvent.change(screen.getByLabelText("title"), { target: { value: "Taza" } })

    await waitFor(() => expect(screen.queryByText("title missing")).toBeNull())
    expect(screen.getByText("sku missing")).toBeTruthy()
  })
})
