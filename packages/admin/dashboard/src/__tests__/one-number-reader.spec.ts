import { readdirSync, readFileSync } from "fs"
import { join, resolve } from "path"
import { describe, expect, it } from "vitest"

const PACKAGES = resolve(__dirname, "../../../..")
const SOURCES = [
  "admin/dashboard/src",
  "design-system/ui/src/components",
  "plugins/draft-order/src/admin",
  "plugins/loyalty/src/admin",
]

const files = SOURCES.flatMap((source) =>
  readdirSync(join(PACKAGES, source), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/\.(spec|stories)\./.test(file))
    // A code's digits aren't a number.
    .filter((file) => !file.includes("otp-input"))
    .map((file) => join(PACKAGES, source, file))
)

const having = (pattern: RegExp) =>
  files
    .filter((file) => pattern.test(readFileSync(file, "utf8")))
    .map((file) => file.slice(PACKAGES.length + 1).replaceAll("\\", "/"))

/**
 * Every number typed in the admin goes through the ui package's `readNumber`.
 * A field that reads its own is a price saved wrong in some language.
 */
describe("the admin has one reader of numbers", () => {
  it("no field leaves it to the browser, which reads in its own language", () => {
    expect(having(/type="number"/)).toEqual([])
  })

  it("no field brings another reader", () => {
    expect(having(/react-currency-input-field/)).toEqual([])
  })

  it("nobody swaps a comma for a dot, or drops what isn't a digit", () => {
    expect(having(/\.replace\("," ?, ?"\."\)|\.replace\(\/\\D\/g/)).toEqual([])
  })
})
