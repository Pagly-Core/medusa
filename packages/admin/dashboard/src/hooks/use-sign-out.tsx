import { FetchError } from "@medusajs/js-sdk"
import { toast } from "@medusajs/ui"
import { type Location, useNavigate } from "react-router-dom"

import { tabStore } from "../lib/client/tab-store"
import { queryClient } from "../lib/query-client"
import { useLogout } from "./api"

/**
 * Signs the user out and leaves for the login page.
 *
 * What follows the sign-out is awaited here, never passed to the mutation as
 * a per-call callback: those are dropped once the component that started the
 * mutation unmounts, and a menu item unmounts as its menu closes. On any
 * connection slower than the menu's closing, the session ended and the page
 * stayed where it was until a reload.
 *
 * A session that had already ended (401) is signed out all the same. Any
 * other failure leaves the session as it was, so the page stays and says why.
 *
 * `from`: the page the next sign-in comes back to; Home when left out.
 * `stay`: the page works signed out too, so it is kept and asks again who is
 * signed in (an invite for someone who has no account to sign in with).
 */
export const useSignOut = ({
  from,
  stay = false,
}: { from?: Location; stay?: boolean } = {}) => {
  const navigate = useNavigate()
  const { mutateAsync } = useLogout()

  return async () => {
    try {
      await mutateAsync()
    } catch (error) {
      if (!(error instanceof FetchError) || error.status !== 401) {
        toast.error((error as Error).message)
        return
      }
    }
    // Pagly (F-32): the store this tab was on leaves with them; the next
    // sign-in learns its own.
    tabStore()?.forget()
    // Nothing read as the user who left is kept for the next one.
    if (stay) {
      await queryClient.resetQueries()
      return
    }
    queryClient.clear()
    navigate("/login", from ? { state: { from } } : undefined)
  }
}
