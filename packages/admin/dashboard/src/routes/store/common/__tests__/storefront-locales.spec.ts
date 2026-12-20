import fs from "fs"
import path from "path"
import { describe, expect, it } from "vitest"

import {
  STOREFRONT_LOCALE_CODES,
  withStorefrontLocales,
} from "../storefront-locales"

// F-327: the storefront has catalogues for Spanish, English and Portuguese
// alone (Pagly-Core/pagly-storefront-theme-b2c-1#504 offers only those), so
// the store's language picker offers only those.
describe("the languages a store may add", () => {
  it("are the backend's Spanish, English and Portuguese locales", () => {
    expect([...STOREFRONT_LOCALE_CODES].sort()).toEqual([
      "en-AU",
      "en-CA",
      "en-GB",
      "en-US",
      "es-AR",
      "es-ES",
      "es-MX",
      "pt-BR",
      "pt-PT",
    ])
  })

  it("are asked of the backend, so the count and the pages stay right, and search still works", () => {
    expect(
      withStorefrontLocales({ limit: 50, offset: 50, q: "port", order: "name" })
    ).toEqual({
      limit: 50,
      offset: 50,
      q: "port",
      order: "name",
      code: STOREFRONT_LOCALE_CODES,
    })
  })

  // A Spanish, English or Portuguese locale added to the backend's list is
  // offered once it is added here.
  it("are every Spanish, English and Portuguese locale the backend knows", () => {
    const defaults = fs.readFileSync(
      path.resolve(
        __dirname,
        "../../../../../../../modules/translation/src/loaders/defaults.ts"
      ),
      "utf8"
    )
    const known = [...defaults.matchAll(/code: "([^"]+)"/g)]
      .map(([, code]) => code)
      .filter((code) => /^(es|en|pt)(-|$)/.test(code))

    expect(known.length).toBeGreaterThan(0)
    expect([...STOREFRONT_LOCALE_CODES].sort()).toEqual(
      [...new Set(known)].sort()
    )
  })
})
