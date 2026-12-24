import type { TFunction } from "i18next"

import type en from "../i18n/translations/en.json"
import { isFetchError } from "./is-fetch-error"

type Said = `login.errors.${keyof (typeof en)["login"]["errors"]}`

/**
 * Pagly: what /auth answers a person who signs in, resets their password or
 * types a two-step code, and how the screen says it. The backend puts its
 * /admin errors in the admin's language, but a request to /auth names no
 * store's tab, so it answers these in English whatever the language.
 */
const SAID: Record<string, Said> = {
  "Invalid email or password": "login.errors.invalidCredentials",
  // What /auth says instead when a sign-in needs a user behind it, so as not
  // to tell a wrong password from an account without one.
  "Authentication failed": "login.errors.invalidCredentials",
  "Too many password reset requests; try again later":
    "login.errors.tooManyResets",
  "Invalid token": "login.errors.linkEnded",
  "The token was issued before the credentials were updated":
    "login.errors.linkEnded",
  "Invalid MFA challenge code": "login.errors.wrongCode",
  "Invalid MFA verification code": "login.errors.wrongCode",
  "Invalid TOTP code": "login.errors.wrongCode",
  "Recovery code is invalid or already used": "login.errors.usedRecoveryCode",
  "MFA challenge has expired": "login.errors.challengeEnded",
  "MFA challenge has already been completed": "login.errors.challengeEnded",
  "MFA challenge has too many failed attempts": "login.errors.challengeEnded",
  "Too many failed MFA attempts. Try again later.":
    "login.errors.tooManyAttempts",
}

/** Pagly's own refusals of a sign-in or an invite, already worded for people. The platform's have codes too, and English for developers. */
const WORDED = new Set([
  "account_exists",
  "invite_invalid",
  "invite_other_email",
  "invite_required",
  "invite_stale",
  "password_too_weak",
  "store_unavailable",
])

/**
 * A refusal of /auth in the admin's words. One of Pagly's own is shown as it
 * comes; anything else unknown is said in general, never in the server's words.
 */
export const signInErrorMessage = (
  t: TFunction<"translation">,
  error: unknown
): string => {
  if (!isFetchError(error)) {
    return t(
      error instanceof TypeError ? "login.errors.offline" : "login.errors.failed"
    )
  }

  const known = Object.prototype.hasOwnProperty.call(SAID, error.message)
    ? SAID[error.message]
    : undefined
  if (known) {
    return t(known)
  }
  if (error.code === "too_many_requests") {
    return t("login.errors.tooManyAttempts")
  }

  return error.code && error.message && WORDED.has(error.code)
    ? error.message
    : t("login.errors.failed")
}
