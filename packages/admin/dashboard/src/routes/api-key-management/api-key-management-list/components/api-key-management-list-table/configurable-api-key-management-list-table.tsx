import { ConfigurableDataTable } from "../../../../../components/table/configurable-data-table"
import { useApiKeyTableAdapter } from "./api-key-table-adapter"

/** Pagly: the title and Create live in the page header (api-key-management-list.tsx). */
export const ConfigurableApiKeyManagementListTable = ({
  keyType,
}: {
  keyType: "secret" | "publishable"
}) => {
  const adapter = useApiKeyTableAdapter(keyType)

  return <ConfigurableDataTable adapter={adapter} hideHeading />
}
