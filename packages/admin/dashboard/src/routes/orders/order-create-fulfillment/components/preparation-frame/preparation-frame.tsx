import { ExclamationCircle, Spinner } from "@medusajs/icons"
import { Button, Text } from "@medusajs/ui"
import { PropsWithChildren, useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"

import { RouteFocusModal } from "../../../../../components/modals"

/**
 * Pagly: what fills the preparation's modal, with the focus from the start.
 * The modal would focus its X, which the Enter that ends a scan presses.
 */
export const PreparationFrame = ({ children }: PropsWithChildren) => {
  const frame = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!frame.current?.contains(document.activeElement)) {
      frame.current?.focus()
    }
  }, [])

  return (
    <div
      ref={frame}
      tabIndex={-1}
      className="flex size-full flex-col overflow-hidden outline-none"
    >
      {children}
    </div>
  )
}

/**
 * Pagly: the modal while its order is read, and once it can't be: always
 * with its X, never blank.
 */
export const PreparationWait = ({
  failed,
  onRetry,
}: {
  failed: boolean
  onRetry: () => void
}) => {
  const { t } = useTranslation()

  return (
    <PreparationFrame>
      <RouteFocusModal.Header />
      <RouteFocusModal.Body className="text-ui-fg-subtle flex flex-col items-center justify-center gap-y-4">
        {failed ? (
          <>
            <div role="alert" className="flex flex-col items-center gap-y-3">
              <ExclamationCircle />
              <RouteFocusModal.Title asChild>
                <Text size="small" leading="compact" weight="plus">
                  {t("errorBoundary.defaultTitle")}
                </Text>
              </RouteFocusModal.Title>
            </div>
            <Button size="small" variant="secondary" onClick={onRetry}>
              {t("actions.retry")}
            </Button>
          </>
        ) : (
          <>
            <Spinner className="text-ui-fg-muted animate-spin" />
            <RouteFocusModal.Title asChild>
              <Text size="small" leading="compact" weight="plus">
                {t("labels.loading")}
              </Text>
            </RouteFocusModal.Title>
          </>
        )}
      </RouteFocusModal.Body>
    </PreparationFrame>
  )
}
