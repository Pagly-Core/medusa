// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useForm } from "react-hook-form"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Form } from "../../../../components/common/form"
import { ClaimInboundItem } from "../components/claim-create-form/claim-inbound-item"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("../../../../components/common/action-menu", () => ({
  ActionMenu: () => null,
}))

const onUpdate = vi.fn()

const Page = () => {
  const form = useForm({
    defaultValues: { inbound_items: [{ item_id: "item_1", quantity: 1 }] },
  })
  return (
    <Form {...form}>
      <ClaimInboundItem
        item={{ id: "item_1", title: "Taza", quantity: 2000 } as any}
        previewItem={{ return_requested_total: 0 } as any}
        currencyCode="uyu"
        index={0}
        onRemove={() => {}}
        onUpdate={onUpdate}
        form={form as any}
      />
    </Form>
  )
}

const leave = (text: string) => {
  const input = document.querySelector("input") as HTMLInputElement
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: text } })
  fireEvent.blur(input)
  return input
}

beforeEach(() => onUpdate.mockReset())
afterEach(cleanup)

describe("a line's quantity, saved when its field is left", () => {
  it.each(["1.000", "1,000"])("%s is a thousand", (text) => {
    render(<Page />)
    leave(text)

    expect(onUpdate).toHaveBeenCalledWith({ quantity: 1000 })
  })

  it.each(["1,5", "0", "3000"])("%s says why, and isn't saved", (text) => {
    render(<Page />)
    const input = leave(text)

    expect(input.value).toBe(text)
    expect(screen.getByRole("alert").textContent).toBeTruthy()
    expect(onUpdate).not.toHaveBeenCalled()
  })
})
