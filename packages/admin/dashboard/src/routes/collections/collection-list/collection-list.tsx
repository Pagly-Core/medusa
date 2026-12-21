import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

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
      actions={
        <Button size="small" variant="primary" asChild>
          <Link to="/collections/create">{t("actions.create")}</Link>
        </Button>
      }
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
