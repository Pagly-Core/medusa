import { CheckCircle, Trash, XCircle } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import {
  Checkbox,
  CommandBar,
  Container,
  StatusBadge,
  toast,
  usePrompt,
} from "@medusajs/ui"
import { keepPreviousData } from "@tanstack/react-query"
import { RowSelectionState, createColumnHelper } from "@tanstack/react-table"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"

import { ActionMenu } from "../../../../../components/common/action-menu"
import {
  Flag,
  SettingsCardHeader,
  WalletTileIcon,
  currencyFlag,
} from "../../../../../components/common/settings-card"
import { SegmentedTabs } from "../../../../../components/layout/pagly-page"
import { _DataTable } from "../../../../../components/table/data-table"
import { TextHeader } from "../../../../../components/table/table-cells/common/text-cell"
import { useCurrencies } from "../../../../../hooks/api/currencies"
import { usePricePreferences } from "../../../../../hooks/api/price-preferences"
import { useUpdateStore } from "../../../../../hooks/api/store"
import { useDataTable } from "../../../../../hooks/use-data-table"
import { currencyName } from "../../../../../lib/currency-name"
import { useCurrenciesTableQuery } from "../../../common/hooks/use-currencies-table-query"

type StoreCurrencySectionProps = {
  store: HttpTypes.AdminStore
}

const PAGE_SIZE = 10

/** Pagly: the Monedas tabs, bound to `?tax=`; "all" clears it. */
const TAX_TABS = ["all", "inclusive", "exclusive"] as const
type TaxTab = (typeof TAX_TABS)[number]

const TAB_LABELS = {
  all: "store.page.currencies.tabs.all",
  inclusive: "store.page.currencies.tabs.taxInclusive",
  exclusive: "store.page.currencies.tabs.taxExclusive",
} as const satisfies Record<TaxTab, string>

/**
 * Pagly: the Monedas card (Companion App Figma 9186:651). The store's
 * currencies in three tabs (all, taxes included, taxes not included), counted
 * over all of them, not the page shown: the price preferences are read for
 * every supported currency, and a tab asks the currencies list for its codes.
 */
export const StoreCurrencySection = ({ store }: StoreCurrencySectionProps) => {
  const { t } = useTranslation()
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const [params] = useSearchParams()
  const asked = params.get("tax")
  const tab: TaxTab = TAX_TABS.includes(asked as TaxTab)
    ? (asked as TaxTab)
    : "all"

  const { searchParams, raw } = useCurrenciesTableQuery({ pageSize: PAGE_SIZE })

  const supportedCodes = useMemo(
    () => store.supported_currencies?.map((c) => c.currency_code) ?? [],
    [store.supported_currencies]
  )

  const {
    price_preferences: pricePreferences,
    isPending: isPricePreferencesPending,
    isError: isPricePreferencesError,
    error: pricePreferencesError,
  } = usePricePreferences(
    {
      attribute: "currency_code",
      value: supportedCodes,
    },
    {
      enabled: !!supportedCodes.length,
    }
  )

  const prefMap = useMemo(() => {
    return new Map(pricePreferences?.map((pref) => [pref.value!, pref]))
  }, [pricePreferences])

  const tabCodes = useMemo(() => {
    const included = supportedCodes.filter(
      (code) => !!prefMap.get(code)?.is_tax_inclusive
    )
    return {
      all: supportedCodes,
      inclusive: included,
      exclusive: supportedCodes.filter((code) => !included.includes(code)),
    }
  }, [supportedCodes, prefMap])

  const codes = tabCodes[tab]

  const {
    currencies,
    count,
    isPending: isCurrenciesPending,
    isError: isCurrenciesError,
    error: currenciesError,
  } = useCurrencies(
    {
      code: codes,
      ...searchParams,
    },
    {
      placeholderData: keepPreviousData,
      enabled: !!codes.length,
    }
  )

  const columns = useColumns()

  // A selection belongs to the tab it was made in: the command bar must not
  // act on currencies the merchant can no longer see.
  useEffect(() => {
    setRowSelection({})
  }, [tab])

  // An empty tab asks nothing, and keepPreviousData would still hand back
  // the last tab's rows.
  const withTaxInclusivity = (codes.length ? currencies : [])?.map((c) => ({
    ...c,
    is_tax_inclusive: prefMap.get(c.code)?.is_tax_inclusive,
  }))

  const { table } = useDataTable({
    data: withTaxInclusivity ?? [],
    columns,
    count: count,
    getRowId: (row) => row.code,
    rowSelection: {
      state: rowSelection,
      updater: setRowSelection,
    },
    enablePagination: true,
    enableRowSelection: true,
    pageSize: PAGE_SIZE,
    meta: {
      storeId: store.id,
      supportedCurrencies: store.supported_currencies,
      defaultCurrencyCode: store.supported_currencies?.find((c) => c.is_default)
        ?.currency_code,
      preferencesMap: prefMap,
    },
  })

  const { mutateAsync } = useUpdateStore(store.id)
  const prompt = usePrompt()

  const handleDeleteCurrencies = async () => {
    const ids = Object.keys(rowSelection)

    const result = await prompt({
      title: t("general.areYouSure"),
      description: t("store.removeCurrencyWarning", {
        count: ids.length,
      }),
      confirmText: t("actions.remove"),
      cancelText: t("actions.cancel"),
    })

    if (!result) {
      return
    }

    await mutateAsync(
      {
        supported_currencies:
          store.supported_currencies?.filter(
            (c) => !ids.includes(c.currency_code)
          ) ?? [],
      },
      {
        onSuccess: () => {
          setRowSelection({})
          toast.success(t("store.toast.currenciesRemoved"))
        },
        onError: (e) => {
          toast.error(e.message)
        },
      }
    )
  }

  if (isCurrenciesError) {
    throw currenciesError
  }

  if (isPricePreferencesError) {
    throw pricePreferencesError
  }

  const isLoading =
    isPricePreferencesPending || (!!codes.length && isCurrenciesPending)

  return (
    <Container className="divide-y p-0">
      <SettingsCardHeader
        icon={<WalletTileIcon />}
        title={t("store.currencies")}
        description={t("store.page.currencies.description")}
        editTo="currencies"
        editLabel={t("store.page.currencies.editLabel")}
      />
      <_DataTable
        orderBy={[
          { key: "name", label: t("fields.name") },
          { key: "code", label: t("fields.code") },
        ]}
        search
        searchPlaceholder={t("store.page.currencies.search")}
        tabs={
          supportedCodes.length ? (
            <SegmentedTabs
              param="tax"
              tabs={TAX_TABS.map((value) => ({
                value,
                label: t(TAB_LABELS[value]),
                count: tabCodes[value].length,
              }))}
            />
          ) : undefined
        }
        pagination
        table={table}
        pageSize={PAGE_SIZE}
        columns={columns}
        count={!codes.length ? 0 : count}
        isLoading={!supportedCodes.length ? false : isLoading}
        queryObject={{ ...raw, tax: tab === "all" ? undefined : tab }}
      />
      <CommandBar open={!!Object.keys(rowSelection).length}>
        <CommandBar.Bar>
          <CommandBar.Value>
            {t("general.countSelected", {
              count: Object.keys(rowSelection).length,
            })}
          </CommandBar.Value>
          <CommandBar.Seperator />
          <CommandBar.Command
            action={handleDeleteCurrencies}
            shortcut="r"
            label={t("actions.remove")}
          />
        </CommandBar.Bar>
      </CommandBar>
    </Container>
  )
}

const CurrencyActions = ({
  storeId,
  currency,
  supportedCurrencies,
  defaultCurrencyCode,
  preferencesMap,
}: {
  storeId: string
  currency: HttpTypes.AdminCurrency
  supportedCurrencies: HttpTypes.AdminStoreCurrency[]
  defaultCurrencyCode: string
  preferencesMap: Map<string, HttpTypes.AdminPricePreference>
}) => {
  const { mutateAsync } = useUpdateStore(storeId)
  const { t } = useTranslation()
  const prompt = usePrompt()

  const handleRemove = async () => {
    const result = await prompt({
      title: t("general.areYouSure"),
      description: t("store.removeCurrencyWarning", {
        count: 1,
      }),
      verificationInstruction: t("general.typeToConfirm"),
      verificationText: currency.name,
      confirmText: t("actions.remove"),
      cancelText: t("actions.cancel"),
    })

    if (!result) {
      return
    }

    await mutateAsync(
      {
        supported_currencies: supportedCurrencies.filter(
          (c) => c.currency_code !== currency.code
        ),
      },
      {
        onSuccess: () => {
          toast.success(t("store.toast.currenciesRemoved"))
        },
        onError: (e) => {
          toast.error(e.message)
        },
      }
    )
  }

  const handleToggleTaxInclusivity = async () => {
    await mutateAsync(
      {
        supported_currencies: supportedCurrencies.map((c) => {
          const pref = preferencesMap.get(c.currency_code)
          return {
            ...c,
            is_tax_inclusive:
              c.currency_code === currency.code
                ? !pref?.is_tax_inclusive
                : undefined,
          }
        }),
      },
      {
        onSuccess: () => {
          toast.success(t("store.toast.updatedTaxInclusivitySuccessfully"))
        },
        onError: (e) => {
          toast.error(e.message)
        },
      }
    )
  }

  return (
    <ActionMenu
      groups={[
        {
          actions: [
            {
              icon: preferencesMap.get(currency.code)?.is_tax_inclusive ? (
                <XCircle />
              ) : (
                <CheckCircle />
              ),
              label: preferencesMap.get(currency.code)?.is_tax_inclusive
                ? t("store.disableTaxInclusivePricing")
                : t("store.enableTaxInclusivePricing"),
              onClick: handleToggleTaxInclusivity,
            },
          ],
        },
        {
          actions: [
            {
              icon: <Trash />,
              label: t("actions.remove"),
              onClick: handleRemove,
              disabled: currency.code === defaultCurrencyCode,
            },
          ],
        },
      ]}
    />
  )
}

const columnHelper = createColumnHelper<
  HttpTypes.AdminCurrency & { is_tax_inclusive?: boolean }
>()

const useColumns = () => {
  const { t, i18n } = useTranslation()
  // Pagly: the name first, with its flag and in the admin's language, then
  // the code, as the frame reads.
  const base = useMemo(
    () => [
      columnHelper.accessor("name", {
        header: () => <TextHeader text={t("fields.name")} />,
        cell: ({ row }) => {
          const country = currencyFlag(row.original.code)
          return (
            <div className="flex items-center gap-x-2">
              {country && <Flag country={country} />}
              <span className="text-ui-fg-base truncate font-medium">
                {currencyName(
                  row.original.code,
                  row.original.name,
                  i18n.language
                )}
              </span>
            </div>
          )
        },
      }),
      columnHelper.accessor("code", {
        header: () => <TextHeader text={t("fields.code")} />,
        cell: ({ getValue }) => (
          <span className="text-ui-fg-base font-medium">
            {getValue().toUpperCase()}
          </span>
        ),
      }),
    ],
    [t, i18n.language]
  )

  return useMemo(
    () => [
      columnHelper.display({
        id: "select",
        header: ({ table }) => {
          return (
            <Checkbox
              checked={
                table.getIsSomePageRowsSelected()
                  ? "indeterminate"
                  : table.getIsAllPageRowsSelected()
              }
              onCheckedChange={(value) =>
                table.toggleAllPageRowsSelected(!!value)
              }
            />
          )
        },
        cell: ({ row }) => {
          return (
            <Checkbox
              checked={row.getIsSelected()}
              onCheckedChange={(value) => row.toggleSelected(!!value)}
              onClick={(e) => {
                e.stopPropagation()
              }}
            />
          )
        },
      }),
      ...base,
      columnHelper.accessor("is_tax_inclusive", {
        header: t("fields.taxInclusivePricing"),
        cell: ({ getValue }) => {
          const isTaxInclusive = getValue()
          return (
            <StatusBadge color={isTaxInclusive ? "green" : "grey"}>
              {isTaxInclusive ? t("fields.true") : t("fields.false")}
            </StatusBadge>
          )
        },
      }),
      columnHelper.display({
        id: "actions",
        cell: ({ row, table }) => {
          const {
            supportedCurrencies,
            storeId,
            defaultCurrencyCode,
            preferencesMap,
          } = table.options.meta as {
            supportedCurrencies: HttpTypes.AdminStoreCurrency[]
            storeId: string
            defaultCurrencyCode: string
            preferencesMap: Map<string, HttpTypes.AdminPricePreference>
          }

          return (
            <CurrencyActions
              storeId={storeId}
              currency={row.original}
              supportedCurrencies={supportedCurrencies}
              defaultCurrencyCode={defaultCurrencyCode}
              preferencesMap={preferencesMap}
            />
          )
        },
      }),
    ],
    [base, t]
  )
}
