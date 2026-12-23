import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
import { describe, expect, it } from "vitest"

import { PAGLY_TILE } from "../pagly-brand"

const dashboard = resolve(__dirname, "../../../../..")
const read = (...parts: string[]) => readFileSync(join(...parts), "utf8")

const sourcesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory()
      ? sourcesUnder(path)
      : /\.tsx?$/.test(name)
      ? [path]
      : []
  })

/**
 * Pagly: the browser tab wears the pear tile with the navy mark, the one at
 * the top of the sidebar (the user, 2026-12-23), both in the dashboard's own
 * page and in the page the bundler writes for a built admin.
 */
describe("the admin's favicon", () => {
  it("is the pear tile in the dashboard's page", () => {
    expect(read(dashboard, "index.html")).toContain(
      'rel="icon" type="image/svg+xml" href="/pagly.svg"'
    )
    const svg = read(dashboard, "public", "pagly.svg")
    expect(svg).toContain(`viewBox="${PAGLY_TILE.viewBox}"`)
    expect(svg).toContain(PAGLY_TILE.d)
    expect(svg).toContain(PAGLY_TILE.pear)
    expect(svg).toContain(PAGLY_TILE.navy)
  })

  it("is the pear tile in the built admin's page", () => {
    const source = read(
      dashboard,
      "..",
      "admin-bundler",
      "src",
      "utils",
      "write-static-files.ts"
    )
    const href = source.match(
      /rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml,([^"]+)"/
    )?.[1]
    expect(href).toBeTruthy()
    const svg = decodeURIComponent(href!)
    expect(svg).toContain(`viewBox='${PAGLY_TILE.viewBox}'`)
    expect(svg).toContain(PAGLY_TILE.d)
    expect(svg).toContain(PAGLY_TILE.pear)
    expect(svg).toContain(PAGLY_TILE.navy)
  })
})

describe("the sign-in screens", () => {
  it("all draw the one Pagly logo, never the old avatar box", () => {
    const importers = sourcesUnder(join(dashboard, "src")).filter((file) =>
      /logo-box\/avatar-box/.test(read(file))
    )
    expect(importers).toEqual([])
  })
})
