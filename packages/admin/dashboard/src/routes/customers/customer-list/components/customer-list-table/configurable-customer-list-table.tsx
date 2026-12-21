import { ConfigurableDataTable } from "../../../../../components/table/configurable-data-table"
import { useCustomerTableAdapter } from "./customer-table-adapter"

/** Pagly: the page header holds the title and the actions. */
export const ConfigurableCustomerListTable = () => {
  const adapter = useCustomerTableAdapter()

  return <ConfigurableDataTable adapter={adapter} hideHeading />
}
