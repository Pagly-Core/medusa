import { FetchError } from "@medusajs/js-sdk"
import type { TFunction } from "i18next"
import { describe, expect, it } from "vitest"

import en from "../../i18n/translations/en.json"
import es from "../../i18n/translations/es.json"
import { signInErrorMessage } from "../sign-in-error"

/**
 * Pagly: the sign-in and reset screens call /auth, which the backend doesn't
 * translate (no request there names a tab's store), so each refusal a merchant
 * can meet is said here.
 */

const words = (language: typeof es | typeof en) =>
  ((key: string) =>
    key
      .split(".")
      .reduce<any>((level, name) => level?.[name], language)) as unknown as TFunction<"translation">

const refused = (message: string, status = 401, code?: string) =>
  new FetchError(message, "", status, code)

describe("signInErrorMessage", () => {
  it.each([
    ["Invalid email or password", "El email o la contraseña no coinciden. Probá de nuevo."],
    ["Authentication failed", "El email o la contraseña no coinciden. Probá de nuevo."],
    ["Too many password reset requests; try again later", "Ya enviamos varios emails para cambiar la contraseña. Probá de nuevo más tarde."],
    ["Invalid token", "Este enlace ya no sirve. Pedí uno nuevo."],
    ["The token was issued before the credentials were updated", "Este enlace ya no sirve. Pedí uno nuevo."],
    ["Invalid MFA challenge code", "El código no es correcto. Probá de nuevo."],
    ["MFA challenge has expired", "Se venció el tiempo para ingresar el código. Iniciá sesión de nuevo."],
    ["Recovery code is invalid or already used", "Ese código de recuperación no es correcto o ya lo usaste. Probá con otro."],
  ])("says «%s» in Spanish", (message, said) => {
    expect(signInErrorMessage(words(es), refused(message))).toBe(said)
  })

  it("reads well in English too", () => {
    expect(signInErrorMessage(words(en), refused("Invalid email or password"))).toBe(
      "The email and password don't match. Try again."
    )
  })

  it("says too many tries by the code, in the language of the screen", () => {
    const error = refused(
      "Hubo demasiados intentos fallidos. Probá de nuevo en unos minutos.",
      429,
      "too_many_requests"
    )
    expect(signInErrorMessage(words(en), error)).toBe(
      "Too many tries. Wait a few minutes and try again."
    )
    expect(signInErrorMessage(words(es), error)).toBe(
      "Hubo demasiados intentos. Probá de nuevo en unos minutos."
    )
  })

  it("never shows a server's own failure, or the browser's", () => {
    expect(signInErrorMessage(words(es), refused("An unknown error occurred.", 500))).toBe(
      "Algo salió mal. Probá de nuevo en un momento."
    )
    expect(signInErrorMessage(words(es), new TypeError("Failed to fetch"))).toBe(
      "No pudimos conectarnos. Revisá tu conexión y probá de nuevo."
    )
  })

  it("keeps a refusal Pagly already words", () => {
    const said = "Solo una persona invitada puede crear su acceso. Pedile una invitación a quien administra la tienda."
    expect(signInErrorMessage(words(es), refused(said, 403, "invite_required"))).toBe(said)
  })

  it.each(["invalid_request_error", "invalid_state_error", "some_new_code"])(
    "says in general a refusal of the platform's, though it has a code (%s)",
    (code) => {
      expect(
        signInErrorMessage(words(es), refused("Auth identity with id: authid_1 was not found", 422, code))
      ).toBe("Algo salió mal. Probá de nuevo en un momento.")
    }
  )

  it("doesn't show English it doesn't know", () => {
    expect(
      signInErrorMessage(words(es), refused("Provider identity not found while checking verification", 404))
    ).toBe("Algo salió mal. Probá de nuevo en un momento.")
  })
})
