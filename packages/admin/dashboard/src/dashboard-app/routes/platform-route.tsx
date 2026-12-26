import { LoaderFunctionArgs, Navigate, Outlet } from "react-router-dom"

import {
  myStoresQuery,
  platformPagesOf,
  PlatformPage,
  useMyStores,
} from "../../hooks/api/tenants"
import { queryClient } from "../../lib/query-client"

/**
 * Pagly: the route element above a page only the platform may open
 * (Pagly-Core/pagly-app#252, F-323). The sidebar hides Workflows and Search
 * indexes from a store's owner and staff (`usePlatformPages`); one who types
 * the address is sent to Settings rather than to a page the host refuses.
 * Nothing shows until `/admin/tenants` answers, so a platform admin opening
 * the address is never sent away, and a failed answer sends anyone away.
 * `fallback`: where anyone else lands, Settings unless the page says (a new
 * region's form sends them back to Regions; a region's drawers, with ".", to
 * the region under them).
 */
export const PlatformRoute = ({
  page,
  fallback = "/settings",
}: {
  page: PlatformPage
  fallback?: string
}) => {
  const { data, isPending } = useMyStores()

  if (isPending) {
    return null
  }

  return platformPagesOf(data)[page] ? (
    <Outlet />
  ) : (
    <Navigate to={fallback} replace />
  )
}

/**
 * Pagly: a page's loader, run only for someone who may open the page. A
 * route's loaders run before any element draws, so `PlatformRoute` alone
 * would still ask the host for a workflow it refuses: for anyone else the
 * loader answers nothing, and `PlatformRoute` sends them to Settings.
 */
export const whenPlatformPage =
  <T,>(page: PlatformPage, loader: (args: LoaderFunctionArgs) => T) =>
  async (args: LoaderFunctionArgs): Promise<Awaited<T> | null> => {
    const stores = await queryClient
      .fetchQuery(myStoresQuery)
      .catch(() => undefined)

    return platformPagesOf(stores)[page] ? await loader(args) : null
  }

/**
 * Pagly: a breadcrumb drawn only once its route's loader answered. The
 * shell draws every matched route's breadcrumb, even under a
 * `PlatformRoute` that is sending the person away, and a workflow's asks
 * the host for the execution: with `whenPlatformPage`'s empty answer it
 * draws nothing.
 */
export const whenLoaded =
  <M extends { loaderData?: unknown }, R>(breadcrumb: (match: M) => R) =>
  (match: M): R | null =>
    match.loaderData == null ? null : breadcrumb(match)
