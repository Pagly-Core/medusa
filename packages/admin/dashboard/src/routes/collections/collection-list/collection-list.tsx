import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useTranslation } from "react-i18next"

import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { CollectionListTable } from "./components/collection-list-table"
import { ConfigurableCollectionListTable } from "./components/collection-list-table/configurable-collection-list-table"

export const CollectionList = () => {
  const { t } = useTranslation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  return (
    <PaglyListPage
      title={t("collections.domain")}
      subtitle={isViewConfigEnabled ? t("collections.subtitle") : undefined}
      primary={{
        label: t("emptyStates.collections.action"),
        to: "/collections/create",
      }}
    >
      <LayoutComposer
        widgetsZonePrefix="product_collection.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="CollectionListTable">
              {isViewConfigEnabled ? (
                <ConfigurableCollectionListTable />
              ) : (
                <CollectionListTable />
              )}
            </LayoutComposer.Entry>
          ),
        }}
      />
    </PaglyListPage>
  )
}
