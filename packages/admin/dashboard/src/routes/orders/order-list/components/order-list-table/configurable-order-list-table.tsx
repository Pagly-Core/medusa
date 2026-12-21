import { Outlet } from "react-router-dom"

import { ConfigurableDataTable } from "../../../../../components/table/configurable-data-table"
import { useOrderTableAdapter } from "./order-table-adapter"

/** Pagly: the page header holds the title and the actions. */
export const ConfigurableOrderListTable = () => {
  const adapter = useOrderTableAdapter()

  return (
    <>
      <ConfigurableDataTable adapter={adapter} hideHeading />
      <Outlet />
    </>
  )
}
