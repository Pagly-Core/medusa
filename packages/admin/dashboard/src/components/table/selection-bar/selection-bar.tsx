import type { ReactNode } from "react"
import type { ListBulkResource } from "../../../lib/list-bulk"

export type SelectionBarProps = {
  resource: ListBulkResource
  count: number
  total: number
  all: boolean
  page: boolean | "indeterminate"
  onTogglePage: (value: boolean) => void
  onSelectAll: () => void
  onClear: () => void
  children?: ReactNode
}
export const SelectionBar = (_props: SelectionBarProps) => null
