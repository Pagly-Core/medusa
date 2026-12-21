import { ConfigurableDataTable } from "../../../../../components/table/configurable-data-table"
import { usePriceListTableAdapter } from "./price-list-table-adapter"

/** Pagly: the page header holds the title and the actions. */
export const ConfigurablePriceListListTable = () => {
  const adapter = usePriceListTableAdapter()

  return <ConfigurableDataTable adapter={adapter} hideHeading />
}
