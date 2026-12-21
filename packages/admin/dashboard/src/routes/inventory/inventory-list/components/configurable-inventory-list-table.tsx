import { ConfigurableDataTable } from "../../../../components/table/configurable-data-table"
import { useInventoryTableAdapter } from "./inventory-table-adapter"

/** Pagly: the page header holds the title and the actions. */
export const ConfigurableInventoryListTable = () => {
  const adapter = useInventoryTableAdapter()

  return <ConfigurableDataTable adapter={adapter} hideHeading />
}
