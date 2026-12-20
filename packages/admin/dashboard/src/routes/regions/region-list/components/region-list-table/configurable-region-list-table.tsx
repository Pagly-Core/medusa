import { useTranslation } from "react-i18next"

import { usePlatformPages } from "../../../../../hooks/api/tenants"
import { ConfigurableDataTable } from "../../../../../components/table/configurable-data-table"
import { useRegionTableAdapter } from "./region-table-adapter"

export const ConfigurableRegionListTable = () => {
  const { t } = useTranslation()
  const adapter = useRegionTableAdapter()
  // Pagly: Create for the platform with no store open only (F-254).
  const { regionCreate } = usePlatformPages()

  return (
    <ConfigurableDataTable
      adapter={adapter}
      heading={t("regions.domain")}
      subHeading={t("regions.subtitle")}
      actions={
        regionCreate ? [{ label: t("actions.create"), to: "create" }] : []
      }
    />
  )
}
