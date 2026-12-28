"use client"

import { useLocale } from "react-aria"

import {
  isUnread,
  numberProblem,
  unreadText,
  type NumberFieldOptions,
} from "@/utils/read-number"

/** Pagly: what is wrong with a value a form keeps, in the admin's language; undefined for a number. */
export const useNumberProblem = (
  value: unknown,
  options?: NumberFieldOptions
) => {
  const { locale } = useLocale()

  return isUnread(value)
    ? numberProblem(unreadText(value), locale, options)
    : undefined
}
