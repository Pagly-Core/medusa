import { ConfigurableDataTable } from "../../../../../components/table/configurable-data-table"
import { useProductOptionTableAdapter } from "./product-option-table-adapter"

/** Pagly: the page header holds the title and the actions. */
export const ConfigurableProductOptionListTable = () => {
  const adapter = useProductOptionTableAdapter()

  return <ConfigurableDataTable hideHeading adapter={adapter} />
}
