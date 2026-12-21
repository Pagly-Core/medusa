import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { LayoutComposer } from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { useRequireRbacFeature } from "../../../hooks/use-require-rbac-feature"
import { usePermissions } from "../../../providers/permissions-provider"
import { RoleListTable } from "./components/role-list-table"

export const RoleList = () => {
  const { t } = useTranslation()
  const isRbacEnabled = useRequireRbacFeature()
  const { hasPermission } = usePermissions()

  if (!isRbacEnabled) {
    return null
  }

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={t("roles.domain")}
        subtitle={t("roles.subtitle")}
        actions={
          hasPermission("rbac_role:create") && (
            <Button size="small" variant="primary" asChild>
              <Link to="create">{t("actions.create")}</Link>
            </Button>
          )
        }
      />
      <LayoutComposer
        widgetsZonePrefix="role.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="RoleListTable">
              <RoleListTable />
            </LayoutComposer.Entry>
          ),
        }}
      />
    </div>
  )
}
