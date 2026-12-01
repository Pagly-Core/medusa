import { Button, Container } from "@medusajs/ui"
import { keepPreviousData } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { Link, Outlet, useLocation } from "react-router-dom"

import { HttpTypes } from "@medusajs/types"
import {
  PaglyListPage,
  SegmentedTabs,
} from "../../../../../components/layout/pagly-page"
import { _DataTable } from "../../../../../components/table/data-table"
import { useProducts } from "../../../../../hooks/api/products"
import { useVariants } from "../../../../../hooks/api/product-variants"
import { useStore } from "../../../../../hooks/api/store"
import { useProductTableFilters } from "../../../../../hooks/table/filters/use-product-table-filters"
import { useProductTableQuery } from "../../../../../hooks/table/query/use-product-table-query"
import { useDataTable } from "../../../../../hooks/use-data-table"
import { listFields } from "../../list-fields"
import { useProductListColumns } from "./product-list-columns"

const PAGE_SIZE = 20

/** The status tabs, in the Figma's order. Each count is one light read. */
const TABS = ["all", "published", "draft"] as const

const useStatusCounts = () => {
  const base = { limit: 1, fields: "id", is_giftcard: false }
  const all = useProducts(base)
  const published = useProducts({ ...base, status: ["published"] } as any)
  const draft = useProducts({ ...base, status: ["draft"] } as any)
  return { all: all.count, published: published.count, draft: draft.count }
}

export const ProductListTable = () => {
  const { t } = useTranslation()
  const location = useLocation()

  const { searchParams, raw } = useProductTableQuery({ pageSize: PAGE_SIZE })
  const { products, count, isLoading, isError, error } = useProducts(
    {
      ...searchParams,
      fields: listFields(),
      is_giftcard: false,
    },
    // The loader prefetched this same query (list-fields.ts).
    { placeholderData: keepPreviousData }
  )

  const counts = useStatusCounts()
  const { count: variantCount } = useVariants({ limit: 1, fields: "id" })
  const { store } = useStore()
  const currency =
    store?.supported_currencies?.find((c) => c.is_default)?.currency_code ??
    store?.supported_currencies?.[0]?.currency_code ??
    ""

  // The tabs stand for the status filter, so it leaves the filter menu.
  const filters = useProductTableFilters().filter((f) => f.key !== "status")
  const columns = useProductListColumns(currency)

  const { table } = useDataTable({
    data: (products ?? []) as HttpTypes.AdminProduct[],
    columns,
    count,
    enablePagination: true,
    pageSize: PAGE_SIZE,
    getRowId: (row) => row.id,
  })

  if (isError) {
    throw error
  }

  const facts = [
    counts.all !== undefined &&
      t("products.list.productCount", { count: counts.all }),
    variantCount !== undefined &&
      t("products.variantCount", { count: variantCount }),
  ].filter(Boolean) as string[]

  return (
    <PaglyListPage
      title={t("products.domain")}
      facts={facts}
      actions={
        <>
          <Button size="small" variant="secondary" asChild>
            <Link to={`export${location.search}`}>{t("actions.export")}</Link>
          </Button>
          <Button size="small" variant="secondary" asChild>
            <Link to={`import${location.search}`}>{t("actions.import")}</Link>
          </Button>
          <Button size="small" variant="primary" asChild>
            <Link to="create">{t("products.list.create")}</Link>
          </Button>
        </>
      }
    >
      <Container className="divide-y overflow-hidden p-0">
        <_DataTable
          table={table}
          columns={columns}
          count={count}
          pageSize={PAGE_SIZE}
          filters={filters}
          search
          pagination
          isLoading={isLoading}
          queryObject={raw}
          navigateTo={(row) => `${row.original.id}`}
          tabs={
            <SegmentedTabs
              param="status"
              tabs={TABS.map((value) => ({
                value,
                label: t(`products.list.tabs.${value}`),
                count: counts[value],
              }))}
            />
          }
          orderBy={[
            { key: "title", label: t("fields.title") },
            { key: "created_at", label: t("fields.createdAt") },
            { key: "updated_at", label: t("fields.updatedAt") },
          ]}
          noRecords={{
            kind: "products",
            action: {
              to: "create",
              label: t("emptyStates.products.action"),
            },
          }}
        />
      </Container>
      <Outlet />
    </PaglyListPage>
  )
}
