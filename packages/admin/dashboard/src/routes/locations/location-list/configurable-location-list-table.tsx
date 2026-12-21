import { ConfigurableDataTable } from "../../../components/table/configurable-data-table"
import { useLocationTableAdapter } from "./location-table-adapter"

/** Pagly: the title and Create live in the page header (location-list.tsx). */
export const ConfigurableLocationListTable = () => {
  const adapter = useLocationTableAdapter()

  return <ConfigurableDataTable adapter={adapter} hideHeading layout="fill" />
}
