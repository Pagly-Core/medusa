import { Outlet } from "react-router-dom"

import { ConfigurableDataTable } from "../../../../../components/table/configurable-data-table"
import { useProductTableAdapter } from "./product-table-adapter"

/** Pagly: the page header holds the title and the actions. */
export const ConfigurableProductListTable = () => {
  const adapter = useProductTableAdapter()

  return (
    <>
      <ConfigurableDataTable hideHeading adapter={adapter} />
      <Outlet />
    </>
  )
}
