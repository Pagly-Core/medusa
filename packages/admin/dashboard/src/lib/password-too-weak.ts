import { isFetchError } from "./is-fetch-error"

/**
 * Pagly: the words of a password Pagly's backend rejects with
 * `400 { code: "password_too_weak", message }`, or null for any other error.
 * The message is a whole sentence ("La contraseña tiene que tener al menos 10
 * caracteres e incluir números."), so the screen shows it as it comes.
 */
export const passwordTooWeakMessage = (error: unknown): string | null => {
  if (
    isFetchError(error) &&
    error.status === 400 &&
    error.code === "password_too_weak"
  ) {
    return error.message
  }

  return null
}
