import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useTranslation } from "react-i18next"

import { LayoutComposer } from "../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../components/layout/pagly-page"
import { PropertyLabelsList } from "./components/property-labels-list"

export const PropertyLabels = () => {
  const { t } = useTranslation()

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={t("propertyLabels.title")}
        subtitle={t("propertyLabels.subtitle")}
      />
      <LayoutComposer
        widgetsZonePrefix="property_label.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="PropertyLabelListTable">
              <PropertyLabelsList />
            </LayoutComposer.Entry>
          ),
        }}
      />
    </div>
  )
}
