// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useForm, UseFormReturn } from "react-hook-form"
import { afterEach, describe, expect, it } from "vitest"

import {
  PROMOTION_COMBINATIONS_KEY,
  PromotionCombinationsProps,
} from "../../../../../lib/promotion-combinations"
import { CombinationsField } from "./combinations-field"
import type { CreatePromotionSchemaType } from "./form-schema"

const registry = globalThis as Record<string, unknown>
const shown: { props?: PromotionCombinationsProps } = {}
let form: UseFormReturn<CreatePromotionSchemaType>

const Section = (props: PromotionCombinationsProps) => {
  shown.props = props
  return (
    <button type="button" onClick={() => props.onChange(["bank"])}>
      section
    </button>
  )
}

const Form = ({ values }: { values: Record<string, unknown> }) => {
  form = useForm<CreatePromotionSchemaType>({ defaultValues: values as never })
  return <CombinationsField form={form} />
}

const CODE = {
  code: "BIENVENIDA10",
  is_automatic: "false",
  application_method: { type: "percentage", target_type: "items", value: "10" },
}

afterEach(() => {
  cleanup()
  delete registry[PROMOTION_COMBINATIONS_KEY]
  delete shown.props
})

describe("Combinaciones on Crear promoción", () => {
  it("shows nothing while no plugin registers a section", () => {
    const { container } = render(<Form values={CODE} />)
    expect(container.childElementCount).toBe(0)
  })

  it("hands the section the discount as typed, and keeps its choice", () => {
    registry[PROMOTION_COMBINATIONS_KEY] = Section
    render(<Form values={CODE} />)

    expect(shown.props).toMatchObject({
      kind: "code",
      name: "BIENVENIDA10",
      percentage: 10,
      amount: null,
      value: undefined,
    })

    fireEvent.click(screen.getByRole("button"))
    expect(form.getValues("combines_with")).toEqual(["bank"])
    expect(shown.props?.value).toEqual(["bank"])
  })

  it("follows the kind of discount and its amount", () => {
    registry[PROMOTION_COMBINATIONS_KEY] = Section
    render(<Form values={CODE} />)

    act(() => form.setValue("is_automatic", "true"))
    expect(shown.props?.kind).toBe("automatic")

    act(() => {
      form.setValue("application_method.type", "fixed")
      form.setValue("application_method.currency_code", "uyu")
      form.setValue("application_method.value", "500")
    })
    expect(shown.props).toMatchObject({
      percentage: null,
      amount: 500,
      currency_code: "uyu",
    })

    act(() => form.setValue("application_method.target_type", "shipping_methods"))
    expect(shown.props?.kind).toBe("shipping")
  })

  it("leaves out a percentage that can't be saved", () => {
    registry[PROMOTION_COMBINATIONS_KEY] = Section
    render(
      <Form
        values={{
          ...CODE,
          application_method: { ...CODE.application_method, value: "250" },
        }}
      />
    )
    expect(shown.props?.percentage).toBeNull()
  })
})
