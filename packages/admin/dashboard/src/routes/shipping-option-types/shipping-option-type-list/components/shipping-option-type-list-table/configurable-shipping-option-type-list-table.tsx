import { ConfigurableDataTable } from "../../../../../components/table/configurable-data-table"
import { useShippingOptionTypeTableAdapter } from "./shipping-option-type-table-adapter"

export const ConfigurableShippingOptionTypeListTable = () => {
  const adapter = useShippingOptionTypeTableAdapter()

  // Pagly: no Create; a store only reads the platform's types
  // (Pagly-Core/pagly-app#252). The title is the page header's
  // (shipping-option-type-list.tsx).
  return <ConfigurableDataTable adapter={adapter} hideHeading />
}
