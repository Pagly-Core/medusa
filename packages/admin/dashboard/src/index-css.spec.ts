import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

const css = readFileSync(join(__dirname, "index.css"), "utf8")
const at = css.indexOf("@media (pointer: coarse)")
const rule = css.slice(at, css.indexOf("\n}", at))

// Safari on an iPhone zooms the page in on a field whose text is under 16px,
// and the kit's fields are 13px.
describe("a field on a phone", () => {
  it("is 16px, so the page does not zoom in on it", () => {
    expect(at).toBeGreaterThan(-1)
    expect(rule).toContain("font-size: 16px !important")
    for (const field of ["input", "textarea", "select", '[contenteditable="true"]']) {
      expect(rule).toMatch(new RegExp(`^\\s*${field.replace(/[[\]]/g, "\\$&")}(:not|[\\s,])`, "m"))
    }
  })

  it("wins over the kit's own sizes: in no layer", () => {
    const before = css.slice(0, at)
    expect(before.split("{").length).toBe(before.split("}").length)
  })

  it("never turns off zooming with two fingers", () => {
    const html = readFileSync(join(__dirname, "../index.html"), "utf8")
    expect(html).not.toMatch(/maximum-scale|user-scalable/)
  })
})
