import { ConfigurableDataTable } from "../../../../components/table/configurable-data-table"
import { useSalesChannelTableAdapter } from "./sales-channel-table-adapter"

/** Pagly: the title and Create live in the page header (sales-channel-list.tsx). */
export const ConfigurableSalesChannelListTable = () => {
  const adapter = useSalesChannelTableAdapter()

  return <ConfigurableDataTable adapter={adapter} hideHeading />
}
