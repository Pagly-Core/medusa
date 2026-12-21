import { Outlet } from "react-router-dom"

import { ConfigurableDataTable } from "../../../../../components/table/configurable-data-table"
import { usePromotionTableAdapter } from "./promotion-table-adapter"

/** Pagly: the page header holds the title and the actions. */
export const ConfigurablePromotionListTable = () => {
  const adapter = usePromotionTableAdapter()

  return (
    <>
      <ConfigurableDataTable adapter={adapter} hideHeading />
      <Outlet />
    </>
  )
}
