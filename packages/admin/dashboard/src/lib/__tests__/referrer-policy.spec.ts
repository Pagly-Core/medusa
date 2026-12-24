import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

const admin = resolve(__dirname, "../../../..")

/**
 * Pagly: the addresses of an invite and of a password reset have a token, and
 * access logs keep the page each request comes from. So every request says
 * only which site it comes from. Not `no-referrer`: the storefront finds the
 * editor that frames it by the referrer's origin.
 */
describe("the page a request of the admin comes from", () => {
  it.each([
    ["the dashboard's page", "dashboard/index.html"],
    ["the built admin's page", "admin-bundler/src/utils/write-static-files.ts"],
  ])("is only its origin, from the first request on, in %s", (_, file) => {
    const html = readFileSync(resolve(admin, file), "utf8")
    const policy = html.indexOf('<meta name="referrer" content="strict-origin"')
    const first = html.indexOf("<link")

    expect(policy).toBeGreaterThan(-1)
    expect(policy).toBeLessThan(first)
  })
})
