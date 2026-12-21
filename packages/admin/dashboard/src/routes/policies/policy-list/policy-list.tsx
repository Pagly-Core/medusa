import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useTranslation } from "react-i18next"

import { LayoutComposer } from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { useRequireRbacFeature } from "../../../hooks/use-require-rbac-feature"
import { PolicyListTable } from "./components/policy-list-table"

export const PolicyList = () => {
  const { t } = useTranslation()
  const isRbacEnabled = useRequireRbacFeature()

  if (!isRbacEnabled) {
    return null
  }

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={t("policies.domain")}
        subtitle={t("policies.subtitle")}
      />
      <LayoutComposer
        widgetsZonePrefix="policy.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="PolicyListTable">
              <PolicyListTable />
            </LayoutComposer.Entry>
          ),
        }}
      />
    </div>
  )
}
