import { ConfigurableDataTable } from "../../../../../components/table/configurable-data-table"
import { useRegionTableAdapter } from "./region-table-adapter"

/** Pagly: the title and Create live in the page header (region-list.tsx). */
export const ConfigurableRegionListTable = () => {
  const adapter = useRegionTableAdapter()

  return <ConfigurableDataTable adapter={adapter} hideHeading />
}
