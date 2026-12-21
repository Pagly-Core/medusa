import { ConfigurableDataTable } from "../../../../../components/table/configurable-data-table"
import { useCollectionTableAdapter } from "./collection-table-adapter"

/** Pagly: the page header holds the title and the actions. */
export const ConfigurableCollectionListTable = () => {
  const adapter = useCollectionTableAdapter()

  return <ConfigurableDataTable hideHeading adapter={adapter} />
}
