import { findUnread, toast } from "@medusajs/ui"
import { useCallback } from "react"
import { useFormContext, UseFormReturn } from "react-hook-form"
import { useTranslation } from "react-i18next"

/** The most texts a toast names. */
const NAMED = 5

/**
 * Pagly: whether every number of a form was read, to ask before it is saved.
 * When one wasn't, its field says why: the first on the page takes the focus,
 * and a grid's cells, which may be out of sight, are marked and named.
 * `ownForm` is for who asks from outside the form's provider.
 */
export const useNumbersAreRead = (ownForm?: UseFormReturn<any>) => {
  const context = useFormContext()
  const form = ownForm ?? context
  const { t } = useTranslation()

  return useCallback(
    (page?: ParentNode | null) => {
      const inputs = [
        ...(page?.querySelectorAll<HTMLInputElement>("input[data-unread]") ??
          []),
      ]
      // Each one says it under itself.
      inputs.forEach((input) => input.checkValidity())
      const fields = inputs.filter((input) => !input.dataset.field)
      const unseen = findUnread(form?.getValues()).filter(
        ({ path }) =>
          !fields.some(
            ({ name }) => name && (path === name || path.startsWith(`${name}.`))
          )
      )

      unseen.forEach(({ path, text }) =>
        form.setError(path, {
          type: "unread",
          message: t("validation.unreadNumber", { number: text }),
        })
      )
      fields[0]?.focus()
      if (!fields.length && unseen.length) {
        toast.error(
          t("validation.unreadNumbers", {
            numbers: unseen
              .slice(0, NAMED)
              .map(({ text }) => text)
              .join(" · "),
          })
        )
      }

      return !inputs.length && !unseen.length
    },
    [form, t]
  )
}
