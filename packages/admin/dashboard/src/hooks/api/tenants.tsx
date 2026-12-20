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

export const useMyStores = () =>
  useQuery<MyStores, FetchError>({
    queryKey: myStoresQueryKey,
    queryFn: () => sdk.client.fetch<MyStores>("/admin/tenants"),
    retry: false,
    staleTime: 60_000,
  })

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
