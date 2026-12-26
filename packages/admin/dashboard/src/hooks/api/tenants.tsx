import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { tabStore } from "../../lib/client/tab-store"

/**
 * Pagly: the stores the signed-in person belongs to, for the store menu at
 * the top of the sidebar. `GET /admin/tenants` and `POST
 * /admin/tenants/active` are Pagly's (pagly-admin-app), not core routes: in
 * plain core the read fails and the menu shows the current store alone.
 * Only the fields the menu needs are typed; the route sends more.
 */
export type MyStore = {
  id: string
  name: string
  // null for a platform admin, who sees every store without a membership.
  role: "owner" | "staff" | null
  // When the store was opened to visitors; null while it asks for a password.
  published_at: string | null
}

export type MyStores = {
  tenants: MyStore[]
  active_tenant_id: string | null
  is_platform_admin: boolean
}

// The same key pagly-admin-app's useTenants uses, so both share one read.
export const myStoresQueryKey = ["tenancy", "tenants"] as const

// One read for the hook and for a route's loader (`whenPlatformPage`).
export const myStoresQuery = {
  queryKey: myStoresQueryKey,
  queryFn: () => sdk.client.fetch<MyStores>("/admin/tenants"),
  retry: false,
  staleTime: 60_000,
} as const

export const useMyStores = () => useQuery<MyStores, FetchError>(myStoresQuery)

/**
 * Pagly: the core pages only the platform may open, and whether the person
 * signed in is offered each (Pagly-Core/pagly-app#252). The host serves
 * `/admin/workflows-executions` to a platform admin alone, and
 * `/admin/search-indexes` only to a platform admin with no store open: it
 * manages every store's index. Nothing until `/admin/tenants` answers, and
 * nothing if it fails, so a store never asks for what it is refused.
 * `regionCreate`: the host refuses a new region to anyone acting in a store
 * (`createRefusal`), so Create on Regions is offered with no store open only
 * (Pagly-Core/pagly-admin-app#139, F-254).
 * `regionEdit`: every store of a country shares its region's row, and the host
 * refuses a change to one: with a store open (`changeRefusal`) and with none
 * (it needs a store). So nobody is offered an edit, its countries, its
 * metadata or Delete; turn it on for whoever the host starts taking one from.
 * The one it takes, a store's payment providers from a platform admin, is an
 * API call with no screen (pagly-admin-app `docs/tenancy-byok-payments.md`).
 * `regionSystemProvider`: whether a region shows core's own payment provider,
 * which takes no shopper's payment.
 */
export const platformPagesOf = (data: MyStores | undefined) => {
  const isPlatformAdmin = data?.is_platform_admin === true

  const noStoreOpen = isPlatformAdmin && data?.active_tenant_id === null

  return {
    workflows: isPlatformAdmin,
    searchIndexes: noStoreOpen,
    regionCreate: noStoreOpen,
    regionEdit: false as boolean,
    regionSystemProvider: noStoreOpen,
  }
}

export type PlatformPage = keyof ReturnType<typeof platformPagesOf>

export const usePlatformPages = () => platformPagesOf(useMyStores().data)

const home = () => (__BASE__ === "/" ? "/" : `${__BASE__}/`)

/**
 * Switches the person's active store (null: a platform admin's view of every
 * store). Every cached list belonged to the old store, and the page open may
 * not exist in the new one, so it lands on the new store's home with a full
 * load.
 */
export const useSwitchStore = () =>
  useMutation<unknown, FetchError, string | null>({
    mutationFn: (tenantId) =>
      sdk.client.fetch("/admin/tenants/active", {
        method: "POST",
        body: { tenant_id: tenantId },
      }),
    onSuccess: () => {
      // This tab is the one switching, and loads again in the new store: its
      // last answers name the new store, which is no reason to ask to reload.
      tabStore()?.leave()
      window.location.assign(home())
    },
  })
