import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link, useLocation } from "react-router-dom"
import { getApiKeyTypeFromPathname } from "../common/utils"
import { ApiKeyManagementListTable } from "./components/api-key-management-list-table"
import { ConfigurableApiKeyManagementListTable } from "./components/api-key-management-list-table/configurable-api-key-management-list-table"

import { LayoutComposer } from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"

export const ApiKeyManagementList = () => {
  const { t } = useTranslation()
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
        actions={
          <Button size="small" variant="primary" asChild>
            <Link to="create">{t("actions.create")}</Link>
          </Button>
        }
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
