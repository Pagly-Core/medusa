import { Prompt } from "@medusajs/ui"
import { PropsWithChildren } from "react"
import { FieldValues, UseFormReturn } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { useBlocker } from "react-router-dom"
import { Form } from "../../common/form"

type RouteModalGuardProps = PropsWithChildren<{
  /** Asked as the page is about to be left: whether that loses work. */
  isDirty: () => boolean
  blockSearchParams?: boolean
  onClose?: (isSubmitSuccessful: boolean) => void
}>

type UnsavedPromptProps = {
  open: boolean
  onCancel: () => void
  onContinue: () => void
}

/** Pagly: the question itself, for a way out that isn't a route. */
export const UnsavedPrompt = ({
  open,
  onCancel,
  onContinue,
}: UnsavedPromptProps) => {
  const { t } = useTranslation()

  return (
    <Prompt open={open} variant="confirmation">
      <Prompt.Content>
        <Prompt.Header>
          <Prompt.Title>{t("general.unsavedChangesTitle")}</Prompt.Title>
          <Prompt.Description>
            {t("general.unsavedChangesDescription")}
          </Prompt.Description>
        </Prompt.Header>
        <Prompt.Footer>
          <Prompt.Cancel onClick={onCancel} type="button">
            {t("actions.cancel")}
          </Prompt.Cancel>
          <Prompt.Action onClick={onContinue} type="button">
            {t("actions.continue")}
          </Prompt.Action>
        </Prompt.Footer>
      </Prompt.Content>
    </Prompt>
  )
}

/** Asks before a modal's route is left with unsaved work, form or not. */
export const RouteModalGuard = ({
  isDirty,
  blockSearchParams: blockSearch = false,
  children,
  onClose,
}: RouteModalGuardProps) => {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    // Check both nextLocation and currentLocation state for successful submission
    // This handles browser history navigation (-1) where we set state on current location
    const { isSubmitSuccessful: nextIsSuccessful } = nextLocation.state || {}
    const { isSubmitSuccessful: currentIsSuccessful } =
      currentLocation.state || {}
    const isSubmitSuccessful = nextIsSuccessful || currentIsSuccessful

    if (isSubmitSuccessful) {
      onClose?.(true)
      return false
    }

    const isPathChanged = currentLocation.pathname !== nextLocation.pathname
    const isSearchChanged = currentLocation.search !== nextLocation.search

    if (blockSearch) {
      const shouldBlock = isDirty() && (isPathChanged || isSearchChanged)

      if (isPathChanged) {
        onClose?.(isSubmitSuccessful)
      }

      return shouldBlock
    }

    const shouldBlock = isDirty() && isPathChanged

    if (isPathChanged) {
      onClose?.(isSubmitSuccessful)
    }

    return shouldBlock
  })

  const handleCancel = () => {
    blocker?.reset?.()
  }

  const handleContinue = () => {
    blocker?.proceed?.()
    onClose?.(false)
  }

  return (
    <>
      {children}
      <UnsavedPrompt
        open={blocker.state === "blocked"}
        onCancel={handleCancel}
        onContinue={handleContinue}
      />
    </>
  )
}

type RouteModalFormProps<TFieldValues extends FieldValues> = PropsWithChildren<{
  form: UseFormReturn<TFieldValues>
  blockSearchParams?: boolean
  onClose?: (isSubmitSuccessful: boolean) => void
}>

export const RouteModalForm = <TFieldValues extends FieldValues = any>({
  form,
  children,
  ...guard
}: RouteModalFormProps<TFieldValues>) => {
  const {
    formState: { isDirty },
  } = form

  return (
    <Form {...form}>
      <RouteModalGuard isDirty={() => isDirty} {...guard}>
        {children}
      </RouteModalGuard>
    </Form>
  )
}
