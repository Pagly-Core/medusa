import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { LayoutComposer } from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { ConfigurableLocationListTable } from "./configurable-location-list-table"
import { LocationListTable } from "./location-list-table"

export function LocationList() {
  const { t } = useTranslation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={t("stockLocations.domain")}
        subtitle={
          isViewConfigEnabled ? t("stockLocations.list.description") : undefined
        }
        actions={
          <Button size="small" variant="primary" asChild>
            <Link to="create">{t("stockLocations.list.create")}</Link>
          </Button>
        }
      />
      <LayoutComposer
        widgetsZonePrefix="location.list"
        // Pagly: the list alone. Shipping (and the profiles and option types
        // behind it) is the Envíos page; the routes stay for support by URL.
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <>
              <LayoutComposer.Entry id="stock-locations-table">
                {isViewConfigEnabled ? (
                  <ConfigurableLocationListTable />
                ) : (
                  <LocationListTable />
                )}
              </LayoutComposer.Entry>
            </>
          ),
        }}
      />
    </div>
  )
}
