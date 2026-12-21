import { ConfigurableDataTable } from "../../../../../components/table/configurable-data-table"
import { useProductTagTableAdapter } from "./product-tag-table-adapter"

/** Pagly: the page header holds the title and the actions. */
export const ConfigurableProductTagListTable = () => {
  const adapter = useProductTagTableAdapter()

  return <ConfigurableDataTable hideHeading adapter={adapter} />
}
