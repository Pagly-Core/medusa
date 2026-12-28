"use client"

import * as React from "react"

import { Hint } from "@/components/hint"

/**
 * Pagly: what a number's field says under it when it can't read the text.
 * `field` goes to the LocaleNumberInput, `hint` under its box.
 */
export const useNumberHint = (
  props: { "aria-describedby"?: string },
  onProblem?: (problem: string | undefined) => void
) => {
  const id = React.useId()
  const [problem, setProblem] = React.useState<string>()
  const describedBy = props["aria-describedby"]

  return {
    problem,
    field: {
      onProblem: (next: string | undefined) => {
        setProblem(next)
        onProblem?.(next)
      },
      "aria-describedby": problem
        ? [describedBy, id].filter(Boolean).join(" ")
        : describedBy,
    },
    hint: problem ? (
      <Hint id={id} role="alert" variant="error">
        {problem}
      </Hint>
    ) : null,
  }
}
