import {
  BuildingStorefront,
  Buildings,
  Check,
  CogSixTooth,
  GlobeEurope,
  MagnifyingGlass,
} from "@medusajs/icons"
import { Badge, clx, DropdownMenu, Text, toast } from "@medusajs/ui"
import { ReactNode, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import {
  MyStore,
  MyStores,
  useMyStores,
  useSwitchStore,
} from "../../../hooks/api/tenants"

// A search field joins the list from this many stores; fewer fit at a glance.
export const STORE_SEARCH_FROM = 6
// Rows shown at once; the rest are found with the search or on the stores page.
export const STORES_SHOWN = 5
// Keys the search hands on to the menu: moving to the rows, leaving, closing.
const MENU_KEYS = new Set(["ArrowDown", "ArrowUp", "Tab", "Escape"])

/**
 * Pagly: the store button's menu, like Shopify's store switcher. It lists
 * the person's stores (the current one first, checked), each with their role,
 * switches between them, and leads to the stores page and the store's
 * settings. Signing out is in the user menu at the foot of the sidebar.
 */
export const StoreMenuContent = ({ storeName }: { storeName: string }) => {
  const { t } = useTranslation()
  const { data, isError } = useMyStores()
  const list = !isError && data ? data : null

  return (
    <>
      {list ? (
        <StoreList list={list} />
      ) : (
        <>
          <GroupLabel>{t("app.nav.main.stores")}</GroupLabel>
          <StoreRow name={storeName} current />
        </>
      )}
      {list && (
        <DropdownMenu.Item className="gap-x-2" asChild>
          <Link to="/tenants">
            <Buildings className="text-ui-fg-subtle" />
            {t("app.nav.main.manageStores")}
          </Link>
        </DropdownMenu.Item>
      )}
      <DropdownMenu.Separator />
      <DropdownMenu.Item className="gap-x-2" asChild>
        <Link to="/settings/store">
          <CogSixTooth className="text-ui-fg-subtle" />
          {t("app.nav.main.storeSettings")}
        </Link>
      </DropdownMenu.Item>
    </>
  )
}

const StoreList = ({ list }: { list: MyStores }) => {
  const { t } = useTranslation()
  const switchStore = useSwitchStore()
  const [query, setQuery] = useState("")
  const searchRef = useRef<HTMLInputElement>(null)

  const onSwitch = (tenantId: string | null) =>
    switchStore.mutate(tenantId, {
      onError: (error) => toast.error(error.message),
    })

  const current = list.tenants.filter((s) => s.id === list.active_tenant_id)
  const others = list.tenants.filter((s) => s.id !== list.active_tenant_id)
  const ordered = [...current, ...others]
  const searchable = ordered.length >= STORE_SEARCH_FROM

  // The menu focuses itself as it opens; the search takes the cursor after it,
  // so typing a name filters at once.
  useEffect(() => {
    if (!searchable) {
      return
    }
    const timer = setTimeout(() => searchRef.current?.focus(), 0)
    return () => clearTimeout(timer)
  }, [searchable])
  const needle = query.trim().toLocaleLowerCase()
  const matches = needle
    ? ordered.filter((s) => s.name.toLocaleLowerCase().includes(needle))
    : ordered
  const shown = matches.slice(0, STORES_SHOWN)
  const hidden = matches.length - shown.length

  const roleLabel = (store: MyStore) =>
    store.role
      ? t(`app.nav.main.roles.${store.role}`)
      : list.is_platform_admin
        ? t("app.nav.main.roles.platform")
        : null

  return (
    <>
      {searchable && (
        <div className="px-1 pb-1 pt-0.5">
          <label className="bg-ui-bg-field shadow-borders-base flex h-8 items-center gap-x-2 rounded-md px-2">
            <MagnifyingGlass className="text-ui-fg-muted flex-none" />
            <input
              ref={searchRef}
              type="text"
              aria-label={t("app.nav.main.searchStores")}
              placeholder={t("app.nav.main.searchStores")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              // The menu jumps to the item a typed letter starts; keep letters
              // here, and hand arrows, Tab and Escape on to the menu.
              onKeyDown={(e) => {
                if (!MENU_KEYS.has(e.key)) {
                  e.stopPropagation()
                }
              }}
              className="txt-compact-small text-ui-fg-base placeholder:text-ui-fg-muted min-w-0 flex-1 bg-transparent outline-none"
            />
          </label>
        </div>
      )}
      {list.is_platform_admin && (
        <DropdownMenu.Item
          className="gap-x-2.5 py-1.5"
          aria-current={list.active_tenant_id === null ? "true" : undefined}
          onSelect={() => {
            if (list.active_tenant_id !== null) {
              onSwitch(null)
            }
          }}
        >
          <Avatar>
            <GlobeEurope />
          </Avatar>
          <RowText
            name={t("app.nav.main.platformView")}
            detail={t("app.nav.main.platformViewHint")}
          />
          {list.active_tenant_id === null && <CurrentMark />}
        </DropdownMenu.Item>
      )}
      <GroupLabel>{t("app.nav.main.stores")}</GroupLabel>
      {shown.map((store) => {
        const isCurrent = store.id === list.active_tenant_id
        return (
          <StoreRow
            key={store.id}
            id={store.id}
            name={store.name}
            current={isCurrent}
            role={roleLabel(store)}
            unpublished={!store.published_at}
            onSelect={() => {
              if (!isCurrent) {
                onSwitch(store.id)
              }
            }}
          />
        )
      })}
      {needle && matches.length === 0 && (
        <Text size="small" leading="compact" className="text-ui-fg-muted px-2 py-1.5">
          {t("app.nav.main.noStoresMatch")}
        </Text>
      )}
      {hidden > 0 && (
        <Text size="xsmall" leading="compact" className="text-ui-fg-muted px-2 py-1">
          {t("app.nav.main.moreStores", { count: hidden })}
        </Text>
      )}
    </>
  )
}

const GroupLabel = ({ children }: { children: ReactNode }) => (
  <Text size="xsmall" leading="compact" className="text-ui-fg-muted px-2 pb-1 pt-1.5">
    {children}
  </Text>
)

const Avatar = ({ children, current }: { children: ReactNode; current?: boolean }) => (
  <span
    aria-hidden
    className={clx(
      "txt-compact-xsmall-plus flex size-7 flex-none items-center justify-center rounded-md",
      current
        ? "bg-ui-fg-base text-ui-bg-base"
        : "bg-ui-bg-component text-ui-fg-subtle shadow-borders-base"
    )}
  >
    {children}
  </span>
)

const CurrentMark = () => (
  <Check data-current-mark className="text-ui-fg-base ms-auto flex-none" />
)

const RowText = ({ name, detail }: { name: string; detail?: ReactNode }) => (
  <span className="flex min-w-0 flex-col">
    <Text size="small" weight="plus" leading="compact" className="truncate">
      {name}
    </Text>
    {detail && (
      <Text
        as="span"
        size="xsmall"
        leading="compact"
        className="text-ui-fg-subtle flex items-center gap-x-1.5"
      >
        {detail}
      </Text>
    )}
  </span>
)

const StoreRow = ({
  id,
  name,
  current = false,
  role,
  unpublished = false,
  onSelect,
}: {
  id?: string
  name: string
  current?: boolean
  role?: string | null
  unpublished?: boolean
  onSelect?: () => void
}) => {
  const { t } = useTranslation()
  const detail =
    role || unpublished ? (
      <>
        {role}
        {unpublished && (
          <Badge size="2xsmall">{t("app.nav.main.unpublished")}</Badge>
        )}
      </>
    ) : undefined

  return (
    <DropdownMenu.Item
      data-store-row={id ?? "current"}
      aria-current={current ? "true" : undefined}
      className="gap-x-2.5 py-1.5"
      onSelect={onSelect}
    >
      <Avatar current={current}>
        {/* A whole character: slice() would split an emoji in two. */}
        {Array.from(name)[0]?.toUpperCase() || <BuildingStorefront />}
      </Avatar>
      <RowText name={name} detail={detail} />
      {current && <CurrentMark />}
    </DropdownMenu.Item>
  )
}
