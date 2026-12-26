import type { ReactNode } from "react"

/**
 * `@medusajs/dashboard/components` for a spec: the page header and the table
 * are the dashboard's own sources, so a draft's pages are checked with the
 * pieces every other page has; the composer shows its sections in a row.
 */
export const dashboardMock = async () => {
  const { DataTable } = await import(
    "../../../../../../admin/dashboard/src/components/data-table"
  )
  const { PAGE_HEADER_CLASSES, PageHeader } = await import(
    "../../../../../../admin/dashboard/src/components/layout/pagly-page/page-header"
  )
  const LayoutComposer = ({
    sections,
  }: {
    sections: { main: ReactNode; side?: ReactNode }
  }) => (
    <>
      {sections.main}
      {sections.side}
    </>
  )
  LayoutComposer.Entry = ({ children }: { children: ReactNode }) => (
    <>{children}</>
  )
  return {
    DataTable,
    EmptyState: ({ kind, action }: { kind: string; action?: ReactNode }) => (
      <div data-testid={`empty-${kind}`}>{action}</div>
    ),
    LayoutComposer,
    PAGE_HEADER_CLASSES,
    PageHeader,
  }
}
