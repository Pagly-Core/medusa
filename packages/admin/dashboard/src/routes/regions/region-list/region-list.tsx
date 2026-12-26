import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useTranslation } from "react-i18next"

import { LayoutComposer } from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { usePlatformPages } from "../../../hooks/api/tenants"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { RegionListTable } from "./components/region-list-table"
import { ConfigurableRegionListTable } from "./components/region-list-table/configurable-region-list-table"

export const RegionList = () => {
  const { t } = useTranslation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")
  // Pagly: the host refuses a new region to a store, so only the platform with no store open is
  // offered Create (F-254).
  const { regionCreate } = usePlatformPages()

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={t("regions.domain")}
        subtitle={isViewConfigEnabled ? t("regions.subtitle") : undefined}
        primary={
          regionCreate && {
            label: t("emptyStates.regions.action"),
            to: "/settings/regions/create",
          }
        }
      />
      <LayoutComposer
        widgetsZonePrefix="region.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="RegionListTable">
              {isViewConfigEnabled ? (
                <ConfigurableRegionListTable />
              ) : (
                <RegionListTable />
              )}
            </LayoutComposer.Entry>
          ),
        }}
      />
    </div>
  )
}
