import { AdminStore } from "@medusajs/types"
import { ComponentType } from "react"
import { useTranslation } from "react-i18next"
import { useLoaderData } from "react-router-dom"

import { useStore } from "../../../hooks/api/store"
import { StoreGeneralSection } from "./components/store-general-section"
import { storeLoader } from "./loader"

import { SingleColumnPageSkeleton } from "../../../components/common/skeleton"
import { SingleColumnPage } from "../../../components/layout/pages"
import { PageHeader } from "../../../components/layout/pagly-page"
import { useExtension } from "../../../providers/extension-provider"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { StoreCurrencySection } from "./components/store-currency-section"
import { StoreLocaleSection } from "./components/store-locale-section"

/** What a plugin card in `store.details.main` receives. */
export type StoreCardPartProps = { data: AdminStore }

/**
 * Pagly: Settings › Tienda as the Companion App Figma (9186:651) lays it out,
 * a fixed column with no drag-and-drop layout: Tienda, Monedas, Idiomas
 * (behind the translations flag), the plugin cards placed in
 * `store.details.main` (Contacto de la tienda), then Metadatos.
 */
export const StoreDetail = () => {
  const { t } = useTranslation()
  const initialData = useLoaderData() as Awaited<ReturnType<typeof storeLoader>>
  const isTranslationsEnabled = useFeatureFlag("translation")
  const { getWidgets } = useExtension()
  const cards = getWidgets(
    "store.details.main" as any
  ) as ComponentType<StoreCardPartProps>[]

  const { store, isPending, isError, error } = useStore(undefined, {
    initialData,
  })

  if (isPending || !store) {
    return <SingleColumnPageSkeleton sections={3} showMetadata />
  }

  if (isError) {
    throw error
  }

  return (
    <SingleColumnPage
      widgets={{ before: [], after: [] }}
      data={store}
      showMetadata
      hasOutlet
      header={
        <PageHeader
          title={t("store.page.general.title")}
          subtitle={t("store.page.general.description")}
        />
      }
    >
      <StoreGeneralSection store={store} />
      <StoreCurrencySection store={store} />
      {isTranslationsEnabled && <StoreLocaleSection store={store} />}
      {cards.map((Card, index) => (
        <Card key={index} data={store} />
      ))}
    </SingleColumnPage>
  )
}
