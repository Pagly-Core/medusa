import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { myStoresQueryKey } from "./tenants"

/**
 * Pagly: an invite to a store, for someone who already has an account. One
 * account works across stores, so accepting adds a store to it instead of
 * creating a user. `/admin/tenants/join` is Pagly's (pagly-admin-app), not a
 * core route: it answers only the person signed in with the invited email.
 */
export type StoreInvite = {
  store: { id: string; name: string }
  // Whether the person is in the store already.
  joined: boolean
}

const PATH = "/admin/tenants/join"

// The token goes in a header, not in the address, which access logs keep. They
// keep the page a request comes from too, and this one's address has the token.
const INVITE_HEADER = "x-pagly-invite"
const referrerPolicy: ReferrerPolicy = "no-referrer"

export const useStoreInvite = (token: string) =>
  useQuery<StoreInvite, FetchError>({
    queryKey: ["store-invite", token],
    queryFn: () =>
      sdk.client.fetch<StoreInvite>(PATH, {
        headers: { [INVITE_HEADER]: token },
        referrerPolicy,
      }),
    retry: false,
  })

export const useJoinStore = (token: string) =>
  useMutation<StoreInvite, FetchError, void>({
    mutationFn: () =>
      sdk.client.fetch<StoreInvite>(PATH, {
        method: "POST",
        body: { token },
        referrerPolicy,
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: myStoresQueryKey }),
  })
