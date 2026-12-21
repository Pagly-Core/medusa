import { ConfigurableDataTable } from "../../../../../components/table/configurable-data-table"
import { useCustomerGroupTableAdapter } from "./customer-group-table-adapter"

/** Pagly: the page header holds the title and the actions. */
export const ConfigurableCustomerGroupListTable = () => {
  const adapter = useCustomerGroupTableAdapter()

  return <ConfigurableDataTable adapter={adapter} hideHeading />
}
