import { Prompt } from "@medusajs/ui"
import { useSyncExternalStore } from "react"
import { useTranslation } from "react-i18next"

import { tabStore, type TabStore } from "../../../lib/client/tab-store"

const NEVER = () => () => {}
const UNCHANGED = () => false

/**
 * Pagly (F-32, Pagly-Core/pagly-admin-app#417): the person switched store in
 * another tab. This tab still shows the store it was opened on, and the API
 * now refuses its requests rather than read or save them in the other store,
 * so it asks to be reloaded. Nothing else to do in it: the notice cannot be
 * closed.
 */
export const StoreChangedNotice = ({
  tab = tabStore(),
  reload = () => window.location.reload(),
}: {
  tab?: TabStore | null
  reload?: () => void
}) => {
  const { t } = useTranslation()
  const changed = useSyncExternalStore(
    tab?.subscribe ?? NEVER,
    tab?.changed ?? UNCHANGED,
    UNCHANGED
  )

  return (
    <Prompt open={changed} variant="confirmation">
      <Prompt.Content>
        <Prompt.Header>
          <Prompt.Title>{t("app.storeChanged.title")}</Prompt.Title>
          <Prompt.Description>
            {t("app.storeChanged.description")}
          </Prompt.Description>
        </Prompt.Header>
        <Prompt.Footer>
          <Prompt.Action onClick={reload} type="button">
            {t("app.storeChanged.reload")}
          </Prompt.Action>
        </Prompt.Footer>
      </Prompt.Content>
    </Prompt>
  )
}
