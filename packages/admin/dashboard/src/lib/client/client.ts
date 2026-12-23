import Medusa from "@medusajs/js-sdk"
import i18n from "i18next"

import { installTabStore } from "./tab-store"

export const backendUrl = __BACKEND_URL__ ?? "/"
const authType = __AUTH_TYPE__ ?? "session"
const jwtTokenStorageKey = __JWT_TOKEN_STORAGE_KEY__ || undefined

// Pagly (F-32): every admin request names the store this tab was opened on,
// before the first one goes out (lib/client/tab-store.ts).
installTabStore(backendUrl, {
  sessionEnded: () => i18n.t("login.errors.sessionEnded"),
  language: () => i18n.resolvedLanguage,
})

export const sdk = new Medusa({
  baseUrl: backendUrl,
  auth: {
    type: authType,
    jwtTokenStorageKey,
  },
})

// useful when you want to call the BE from the console and try things out quickly
if (typeof window !== "undefined") {
  ;(window as any).__sdk = sdk
}
