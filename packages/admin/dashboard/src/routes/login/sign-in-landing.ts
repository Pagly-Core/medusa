type SignInState = { from?: { pathname?: string } } | null | undefined

// Stub (red): today's landing.
export const signInLanding = (state: SignInState): string =>
  state?.from?.pathname || "/orders"
