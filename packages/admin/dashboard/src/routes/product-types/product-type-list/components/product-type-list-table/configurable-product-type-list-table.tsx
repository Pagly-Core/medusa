import { ConfigurableDataTable } from "../../../../../components/table/configurable-data-table"
import { useProductTypeTableAdapter } from "./product-type-table-adapter"

/** Pagly: the page header holds the title and the actions. */
export const ConfigurableProductTypeListTable = () => {
  const adapter = useProductTypeTableAdapter()

  return <ConfigurableDataTable hideHeading adapter={adapter} />
}
