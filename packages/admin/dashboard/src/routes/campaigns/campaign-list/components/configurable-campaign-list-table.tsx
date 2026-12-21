import { ConfigurableDataTable } from "../../../../components/table/configurable-data-table"
import { useCampaignTableAdapter } from "./campaign-table-adapter"

/** Pagly: the page header holds the title and the actions. */
export const ConfigurableCampaignListTable = () => {
  const adapter = useCampaignTableAdapter()

  return <ConfigurableDataTable adapter={adapter} hideHeading />
}
