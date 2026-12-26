import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useTranslation } from "react-i18next"
import { useLocation } from "react-router-dom"
import { getApiKeyTypeFromPathname } from "../common/utils"
import { ApiKeyManagementListTable } from "./components/api-key-management-list-table"
import { ConfigurableApiKeyManagementListTable } from "./components/api-key-management-list-table/configurable-api-key-management-list-table"

import { LayoutComposer } from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { useSectionTabs } from "../../../components/layout/section-tabs"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"

export const ApiKeyManagementList = () => {
  const { t } = useTranslation()
  const tabs = useSectionTabs()
  const { pathname } = useLocation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  const keyType = getApiKeyTypeFromPathname(pathname)

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={
          keyType === "publishable"
            ? t("apiKeyManagement.domain.publishable")
            : t("apiKeyManagement.domain.secret")
        }
        subtitle={
          isViewConfigEnabled
            ? keyType === "publishable"
              ? t("apiKeyManagement.subtitle.publishable")
              : t("apiKeyManagement.subtitle.secret")
            : undefined
        }
        primary={{
          label: t("emptyStates.apiKeys.action"),
          to: "create",
        }}
        tabs={tabs}
      />
      <LayoutComposer
        widgetsZonePrefix="api_key.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="ApiKeyManagementListTable">
              {isViewConfigEnabled ? (
                <ConfigurableApiKeyManagementListTable keyType={keyType} />
              ) : (
                <ApiKeyManagementListTable keyType={keyType} />
              )}
            </LayoutComposer.Entry>
          ),
        }}
      />
    </div>
  )
}
