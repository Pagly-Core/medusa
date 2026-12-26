import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useTranslation } from "react-i18next"

import { LayoutComposer } from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { TaxRegionListView } from "./components/tax-region-list-view"

export const TaxRegionsList = () => {
  const { t } = useTranslation()

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={t("taxes.domain")}
        subtitle={t("taxRegions.list.hint")}
        primary={{
          label: t("emptyStates.taxRegions.action"),
          to: "create",
        }}
      />
      <LayoutComposer
        widgetsZonePrefix="tax.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="TaxRegionListView">
              <TaxRegionListView />
            </LayoutComposer.Entry>
          ),
        }}
      />
    </div>
  )
}
