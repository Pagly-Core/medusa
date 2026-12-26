import i18n from "i18next"
import { initReactI18next } from "react-i18next"
import { vi } from "vitest"

import { resources } from "./fixtures/i18n"

// The dashboard's i18next setup (`I18n` and `defaultI18nOptions`), in English
// unless a spec switches language.
i18n.use(initReactI18next).init({
  resources,
  lng: "en",
  fallbackLng: "en",
  fallbackNS: "translation",
  interpolation: {
    escapeValue: false,
  },
  initImmediate: false,
})

// The dashboard's own table and page header render in some specs
// (fixtures/dashboard.tsx); these are what its build and its providers hand them.
Object.assign(globalThis, {
  __BASE__: "/",
  __BACKEND_URL__: "/",
  __STOREFRONT_URL__: "/",
  __AUTH_TYPE__: "session",
  __JWT_TOKEN_STORAGE_KEY__: undefined,
})

vi.mock(
  "../../../../../admin/dashboard/src/providers/feature-flag-provider",
  () => ({ useFeatureFlag: () => false })
)
