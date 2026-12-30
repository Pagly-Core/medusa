import { defineRouteConfig } from "@medusajs/admin-sdk"
import {
  DataTable,
  EmptyState,
  LayoutComposer,
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "@medusajs/dashboard/components"
import { orderNumber } from "@medusajs/dashboard/lib"
import type { HttpTypes } from "@medusajs/types"
import {
  Button,
  Container,
  createDataTableColumnHelper,
  DataTableFilter,
  Tooltip,
} from "@medusajs/ui"
import { keepPreviousData } from "@tanstack/react-query"
import { useMemo } from "react"
import { Link } from "react-router-dom"

import { useCustomers } from "../../hooks/api/customers"
import { useDraftOrders } from "../../hooks/api/draft-orders"
import { useRegions } from "../../hooks/api/regions"
import { useSalesChannels } from "../../hooks/api/sales-channels"
import { useDataTableDateFilters } from "../../hooks/common/use-data-table-date-filters"
import { useDate } from "../../hooks/common/use-date"
import { useQueryParams } from "../../hooks/common/use-query-params"
import { getI18n, useTranslation } from "react-i18next"

const PAGE_SIZE = 20

// Pagly: the breadcrumb, sidebar label, columns and filters are translated.
export const handle = {
  breadcrumb: () => getI18n().t("draftOrders.domain"),
}

const List = () => {
  const { t } = useTranslation()
  const queryParams = useDraftOrderTableQuery({
    pageSize: PAGE_SIZE,
  })

  const { draft_orders, count, isPending, isError, error } = useDraftOrders(
    {
      ...queryParams,
      order: queryParams.order ?? "-created_at",
      fields:
        "+customer.*,+sales_channel.*,+email,+display_id,+custom_display_id,+total,+currency_code,+shipping_total,+tax_total,+discount_total,+items.*,+items.variant.*,+items.variant.product.*,+items.variant.product.shipping_profile.*,+items.variant.options.*,+region.*,+shipping_address.first_name,+shipping_address.last_name,+shipping_address.phone",
    },
    {
      placeholderData: keepPreviousData,
    }
  )

  const columns = useColumns()
  const filters = useFilters()

  if (isError) {
    throw error
  }

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={t("draftOrders.domain")}
        primary={{ label: t("emptyStates.draftOrders.action"), to: "create" }}
      />
      <LayoutComposer
        widgetsZonePrefix="draft_order.list"
        preferredLayoutId="core:single-column"
        sections={{
          main: (
            <LayoutComposer.Entry id="DraftOrderListTable">
              <Container className="overflow-hidden p-0">
                <DataTable
                  data={draft_orders}
                  getRowId={(row) => row.id}
                  columns={columns}
                  filters={filters}
                  isLoading={isPending}
                  pageSize={PAGE_SIZE}
                  rowCount={count}
                  rowHref={(row) => `${row.id}`}
                  emptyState={{
                    empty: {
                      custom: (
                        <EmptyState
                          kind="draftOrders"
                          action={
                            <Button size="small" variant="secondary" asChild>
                              <Link to="create">
                                {t("emptyStates.draftOrders.action")}
                              </Link>
                            </Button>
                          }
                        />
                      ),
                    },
                    filtered: {
                      heading: t("draftOrders.list.filtered.heading"),
                      description: t("draftOrders.list.filtered.description"),
                    },
                  }}
                />
              </Container>
            </LayoutComposer.Entry>
          ),
        }}
      />
    </div>
  )
}

export const config = defineRouteConfig({
  label: "draftOrders.nav",
  translationNs: "translation",
  nested: "/orders",
})

const nameOf = (
  who?: { first_name?: string | null; last_name?: string | null } | null
) =>
  [who?.first_name, who?.last_name]
    .map((name) => name?.trim())
    .filter(Boolean)
    .join(" ")

// Pagly: a draft can have a customer with no email, or only the name of whoever it is for.
const buyerOf = ({
  customer,
  email,
  shipping_address: address,
}: HttpTypes.AdminOrder) => {
  return (
    nameOf(customer) ||
    nameOf(address) ||
    customer?.email ||
    email ||
    customer?.phone ||
    address?.phone ||
    "-"
  )
}

const columnHelper = createDataTableColumnHelper<HttpTypes.AdminOrder>()

const useColumns = () => {
  const { t } = useTranslation()
  const { getFullDate } = useDate()

  return useMemo(
    () => [
      columnHelper.accessor("display_id", {
        header: t("fields.order"),
        // Pagly: the store's own number.
        cell: ({ row }) => orderNumber(row.original),
        enableSorting: true,
      }),
      columnHelper.accessor("created_at", {
        header: t("fields.date"),
        cell: ({ getValue }) => {
          return (
            <Tooltip
              content={getFullDate({ date: getValue(), includeTime: true })}
            >
              <span>{getFullDate({ date: getValue() })}</span>
            </Tooltip>
          )
        },
        enableSorting: true,
      }),
      columnHelper.accessor("customer_id", {
        header: t("fields.customer"),
        cell: ({ row }) => {
          return buyerOf(row.original)
        },
        enableSorting: true,
      }),
      columnHelper.accessor("sales_channel_id", {
        header: t("fields.salesChannel"),
        cell: ({ row }) => {
          return row.original.sales_channel?.name || "-"
        },
        enableSorting: true,
      }),
      columnHelper.accessor("region_id", {
        header: t("fields.region"),
        cell: ({ row }) => {
          return row.original.region?.name || "-"
        },
        enableSorting: true,
      }),
    ],
    [t, getFullDate]
  )
}

const useFilters = (): DataTableFilter[] => {
  const { t } = useTranslation()
  const dateFilterOptions = useDataTableDateFilters()

  const { customers } = useCustomers(
    {
      limit: 1000,
      fields: "id,email,first_name,last_name,phone",
    },
    {
      throwOnError: true,
    }
  )

  const { sales_channels } = useSalesChannels(
    {
      limit: 1000,
      fields: "id,name",
    },
    {
      throwOnError: true,
    }
  )

  const { regions } = useRegions(
    {
      limit: 1000,
      fields: "id,name",
    },
    { throwOnError: true }
  )

  return useMemo(() => {
    return [
      {
        id: "customer_id",
        label: t("fields.customer"),
        options:
          customers
            ?.filter(
              (customer): customer is HttpTypes.AdminCustomer =>
                customer !== null
            )
            .map((customer) => ({
              label:
                customer.email ||
                nameOf(customer) ||
                customer.phone ||
                customer.id,
              value: customer.id,
            })) ?? [],
        type: "select",
      },
      {
        id: "sales_channel_id",
        label: t("fields.salesChannel"),
        options:
          sales_channels?.map((sales_channel) => ({
            label: sales_channel.name,
            value: sales_channel.id,
          })) ?? [],
        type: "select",
      },
      {
        id: "region_id",
        label: t("fields.region"),
        options:
          regions?.map((region) => ({
            label: region.name,
            value: region.id,
          })) ?? [],
        type: "select",
      },
      ...dateFilterOptions,
    ] satisfies DataTableFilter[]
  }, [customers, sales_channels, regions, dateFilterOptions, t])
}

type UseDraftOrderTableQueryProps = {
  prefix?: string
  pageSize?: number
}

/** The table keeps the ids picked as a JSON list; a link may carry a plain id. */
const pickedIds = (value?: string): string[] | undefined => {
  if (!value) {
    return undefined
  }
  try {
    const ids = JSON.parse(value)
    return Array.isArray(ids) ? ids : [String(ids)]
  } catch {
    return [value]
  }
}

export const useDraftOrderTableQuery = ({
  prefix,
  pageSize = 20,
}: UseDraftOrderTableQueryProps) => {
  const queryObject = useQueryParams(
    [
      "offset",
      "q",
      "order",
      "customer_id",
      "region_id",
      "sales_channel_id",
      "created_at",
      "updated_at",
    ],
    prefix
  )

  const {
    offset,
    created_at,
    updated_at,
    customer_id,
    region_id,
    sales_channel_id,
    ...rest
  } = queryObject

  const searchParams: HttpTypes.AdminDraftOrderListParams = {
    limit: pageSize,
    offset: offset ? Number(offset) : 0,
    created_at: created_at ? JSON.parse(created_at) : undefined,
    updated_at: updated_at ? JSON.parse(updated_at) : undefined,
    customer_id: pickedIds(customer_id),
    region_id: pickedIds(region_id),
    sales_channel_id: pickedIds(sales_channel_id),
    ...rest,
  }

  return searchParams
}

export default List
