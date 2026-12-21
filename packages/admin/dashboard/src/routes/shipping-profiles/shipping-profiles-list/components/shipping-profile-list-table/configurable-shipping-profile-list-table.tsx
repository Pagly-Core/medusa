import { ConfigurableDataTable } from "../../../../../components/table/configurable-data-table"
import { useShippingProfileTableAdapter } from "./shipping-profile-table-adapter"

/** Pagly: the title and Create live in the page header (shipping-profile-list.tsx). */
export const ConfigurableShippingProfileListTable = () => {
  const adapter = useShippingProfileTableAdapter()

  return <ConfigurableDataTable adapter={adapter} hideHeading />
}
