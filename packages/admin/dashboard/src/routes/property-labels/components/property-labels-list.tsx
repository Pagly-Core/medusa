import { Container } from "@medusajs/ui"
import { useMemo } from "react"

import { DataTable } from "../../../components/data-table"
import { useEntities } from "../../../hooks/api/views"
import { usePropertyLabelsTableColumns } from "../../../hooks/table/columns"
import { useQueryParams } from "../../../hooks/use-query-params"

const PAGE_SIZE = 15
const PREFIX = "pl"

export const PropertyLabelsList = () => {
  // The entities endpoint returns the full list in one call, so pagination is
  // applied client-side by slicing the current page out of `entities`.
  const { entities, isPending, isError, error } = useEntities()
  const columns = usePropertyLabelsTableColumns()

  const { offset, order } = useQueryParams(["offset", "order"], PREFIX)
  const start = offset ? parseInt(offset, 10) : 0

  const { field, desc } = useMemo(() => {
    const value = order || "module"
    return value.startsWith("-")
      ? { field: value.slice(1), desc: true }
      : { field: value, desc: false }
  }, [order])

  const paginatedEntities = useMemo(() => {
    const sorted = [...(entities ?? [])].sort((a, b) => {
      const comparison = String(a[field] ?? "").localeCompare(
        String(b[field] ?? "")
      )
      return desc ? -comparison : comparison
    })
    return sorted.slice(start, start + PAGE_SIZE)
  }, [entities, field, desc, start])

  if (isError) {
    throw error
  }

  return (
    <Container className="divide-y p-0">
      <DataTable
        columns={columns}
        enablePagination
        enableSearch={false}
        data={paginatedEntities}
        rowCount={entities?.length ?? 0}
        pageSize={PAGE_SIZE}
        prefix={PREFIX}
        isLoading={isPending}
        getRowId={(row) => `${row.module}-${row.name}`}
      />
    </Container>
  )
}
