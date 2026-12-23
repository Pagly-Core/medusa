type SignInState =
  | { from?: { pathname?: string; search?: string } }
  | null
  | undefined

/**
 * Pagly: where a sign-in lands. The page it came from, if any (the
 * protected route sends it here with `state.from`); otherwise Home, `/`.
 * Upstream lands on `/orders`, but Pagly's first page is Home: `/` renders
 * the plugin's Home page, and stock core's `/` still redirects to Orders
 * when no plugin registers one. Upstream's SSO and cloud sign-ins already
 * land on `/`. The page's search comes back with it: an invite's token is
 * in it (routes/invite).
 */
export const signInLanding = (state: SignInState): string =>
  state?.from?.pathname
    ? `${state.from.pathname}${state.from.search ?? ""}`
    : "/"
