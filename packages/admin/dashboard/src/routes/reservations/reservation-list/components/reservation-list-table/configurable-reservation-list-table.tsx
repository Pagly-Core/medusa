import { ConfigurableDataTable } from "../../../../../components/table/configurable-data-table"
import { useReservationTableAdapter } from "./reservation-table-adapter"

/** Pagly: the page header holds the title and the actions. */
export const ConfigurableReservationListTable = () => {
  const adapter = useReservationTableAdapter()

  return <ConfigurableDataTable adapter={adapter} hideHeading />
}
