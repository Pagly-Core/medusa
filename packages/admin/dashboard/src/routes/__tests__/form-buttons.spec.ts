import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { describe, expect, it } from "vitest"

import en from "../../i18n/translations/en.json"
import es from "../../i18n/translations/es.json"

/**
 * Pagly: a form's button never waits, greyed out, for good data. It can
 * always be pressed, and pressing it says what is missing next to the field.
 */
const src = resolve(__dirname, "../..")
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : sources(path)
    return name.endsWith(".tsx") ? [path] : []
  })

describe("the dashboard's form buttons", () => {
  it("are never disabled by a field's error or by what was typed", () => {
    const gated = sources(src).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/disabled=\{([^}]*)\}/g)]
        .filter(([, by]) =>
          /formState\.(errors|isValid)|code\.length|canVerify|overlaps|\.trim\(\)/.test(by)
        )
        .map(([, by]) => `${relative(src, file)}: ${by}`)
    )
    expect(gated).toEqual([])
  })

  it("have their words in both languages", () => {
    for (const messages of [en, es]) {
      expect(messages.login.mfa.codeIncomplete).toBeTruthy()
      expect(messages.login.mfa.recoveryCodeRequired).toBeTruthy()
      expect(messages.profile.mfa.codeIncomplete).toBeTruthy()
      expect(messages.products.import.upload.fileRequired).toBeTruthy()
      expect(messages.orders.allocateItems.error.notEnoughStock).toBeTruthy()
    }
  })
})
