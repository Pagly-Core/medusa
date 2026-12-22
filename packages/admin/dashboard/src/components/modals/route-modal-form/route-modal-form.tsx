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

/** Asks before a modal's route is left with unsaved work, form or not. */
export const RouteModalGuard = ({
  isDirty,
  blockSearchParams: blockSearch = false,
  children,
  onClose,
}: RouteModalGuardProps) => {
  const { t } = useTranslation()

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
      <Prompt open={blocker.state === "blocked"} variant="confirmation">
        <Prompt.Content>
          <Prompt.Header>
            <Prompt.Title>{t("general.unsavedChangesTitle")}</Prompt.Title>
            <Prompt.Description>
              {t("general.unsavedChangesDescription")}
            </Prompt.Description>
          </Prompt.Header>
          <Prompt.Footer>
            <Prompt.Cancel onClick={handleCancel} type="button">
              {t("actions.cancel")}
            </Prompt.Cancel>
            <Prompt.Action onClick={handleContinue} type="button">
              {t("actions.continue")}
            </Prompt.Action>
          </Prompt.Footer>
        </Prompt.Content>
      </Prompt>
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
