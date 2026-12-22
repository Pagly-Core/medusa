import { useEffect } from "react"
import { FieldValues, Path, UseFormReturn } from "react-hook-form"

/**
 * Pagly: for a form in steps. "Continue" checks a step without sending the
 * form, so react-hook-form never looks at a field again as it changes and its
 * error stays on a right answer. This drops a field's error once it changes;
 * after the form is sent, react-hook-form checks each change itself.
 */
export const useForgetFixedErrors = <T extends FieldValues>(
  form: UseFormReturn<T, any, any>
) => {
  const { isSubmitted } = form.formState

  useEffect(() => {
    if (isSubmitted) {
      return
    }

    const { unsubscribe } = form.watch((_, { name }) => {
      if (name) {
        form.clearErrors(name as Path<T>)
      }
    })

    return unsubscribe
  }, [form, isSubmitted])
}
