import { useTranslation } from "react-i18next"

import { HttpTypes } from "@medusajs/types"
import { Container, Heading } from "@medusajs/ui"

import { _DataTable } from "../../../../../components/table/data-table"

import { LinkButton } from "../../../../../components/common/link-button"
import { useDataTable } from "../../../../../hooks/use-data-table"
import { useInventoryTableColumns } from "./use-inventory-table-columns"

const PAGE_SIZE = 20

type VariantInventorySectionProps = {
  inventoryItems: (HttpTypes.AdminInventoryItem & {
    required_quantity?: number
    variant?: HttpTypes.AdminProductVariant
  })[]
}

export function VariantInventorySection({
  inventoryItems,
}: VariantInventorySectionProps) {
  const { t } = useTranslation()

  // Pagly: a sale takes one unit unless the variant is made of more.
  const columns = useInventoryTableColumns({
    showRequired: inventoryItems.some((i) => (i.required_quantity ?? 1) !== 1),
  })

  const { table } = useDataTable({
    data: inventoryItems ?? [],
    columns,
    count: inventoryItems.length,
    enablePagination: true,
    getRowId: (row) => row.id,
    pageSize: PAGE_SIZE,
  })

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-2">
          <Heading level="h2">{t("fields.inventory")}</Heading>
        </div>
      </div>

      <_DataTable
        table={table}
        columns={columns}
        pageSize={PAGE_SIZE}
        count={inventoryItems.length}
        navigateTo={(row) => `/inventory/${row.id}`}
      />
    </Container>
  )
}

export function InventorySectionPlaceholder() {
  const { t } = useTranslation()

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div className="flex flex-col gap-1">
          <Heading level="h2">{t("fields.inventory")}</Heading>
          <span className="txt-small text-ui-fg-subtle">
            {t("products.variant.inventory.notManagedDesc")}
          </span>
        </div>
        <div className="flex items-center gap-x-4">
          <LinkButton to="edit">{t("products.variant.edit.header")}</LinkButton>
        </div>
      </div>
    </Container>
  )
}
