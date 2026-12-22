import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Navigate, useSearchParams } from "react-router-dom"
import { RouteFocusModal } from "../../../components/modals"
import { useInventoryItems, useStockLocations } from "../../../hooks/api"
import { inventoryItemsQueryKeys } from "../../../hooks/api/inventory"
import { InventoryStockForm } from "./components/inventory-stock-form"
import { loadStockEditorItems, readStockEditor } from "./stock-editor-items"

export const InventoryStock = () => {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  // Pagly: what was ticked in the list, every item of it (it opened only the first 20).
  const [selection] = useState(() => readStockEditor(searchParams))

  const picked = useQuery({
    queryKey: inventoryItemsQueryKeys.list({ stock_editor: selection }),
    queryFn: () => loadStockEditorItems(selection!),
    enabled: !!selection,
    // The form starts from what it is given and never takes a later read: it always opens with a fresh one.
    staleTime: 0,
    gcTime: 0,
    refetchOnReconnect: false,
  })
  const listed = useInventoryItems(undefined, {
    enabled: selection === undefined,
  })
  const { isPending, isError, error } = selection ? picked : listed
  const inventory_items = selection ? picked.data : listed.inventory_items

  const {
    stock_locations,
    isPending: isPendingStockLocations,
    isError: isErrorStockLocations,
    error: errorStockLocations,
  } = useStockLocations({
    limit: 9999,
    fields: "id,name",
  })

  const ready =
    !isPending &&
    !!inventory_items &&
    !isPendingStockLocations &&
    !!stock_locations

  // The tab that kept the selection is gone: back to the list.
  if (selection === null) {
    return <Navigate to=".." replace />
  }

  if (isError) {
    throw error
  }

  if (isErrorStockLocations) {
    throw errorStockLocations
  }

  return (
    <RouteFocusModal>
      <RouteFocusModal.Title asChild>
        <span className="sr-only">{t("inventory.stock.title")}</span>
      </RouteFocusModal.Title>
      <RouteFocusModal.Description asChild>
        <span className="sr-only">{t("inventory.stock.description")}</span>
      </RouteFocusModal.Description>
      {ready && (
        <InventoryStockForm
          items={inventory_items}
          locations={stock_locations}
        />
      )}
    </RouteFocusModal>
  )
}
