import type { Resource } from "i18next"

import en from "./en.json"
import es from "./es.json"

// Pagly: only the catalogues the admin offers (SUPPORTED_LANGUAGES in
// ../config). Every upstream one was in the entry bundle, about 4.8 MB of
// 11.7 MB, though none could be read (Pagly-Core/pagly-admin-app#155, F-254).
// Both are read in every session, Spanish with English as its fallback, so
// they load up front rather than on demand. The other files stay for upstream
// merges and the translation scripts.
// Typed as i18next's Resource. Inferred, the catalogs' type outgrew what
// the compiler writes into a declaration (TS7056), and the dts build failed.
const translations: Resource = {
  en: {
    translation: en,
  },
  es: {
    translation: es,
  },
}

export default translations
