import { describe, expect, it } from "vitest"

import { TAB_ID_BUDGET, tabIds } from "../tab-ids"

describe("tabIds", () => {
  it("sends a tab's ids whole, for the API to page, sort, search and count", () => {
    const ids = Array.from({ length: 45 }, (_, i) => `id_${i}`)
    expect(tabIds(ids)).toEqual(ids)
  })

  it("matches nothing for an empty tab", () => {
    expect(tabIds([])).toEqual(["none"])
  })

  it("offers no tab past the address budget", () => {
    expect(tabIds(Array.from({ length: TAB_ID_BUDGET }, (_, i) => `id_${i}`))).toHaveLength(TAB_ID_BUDGET)
    expect(tabIds(Array.from({ length: TAB_ID_BUDGET + 1 }, (_, i) => `id_${i}`))).toBeNull()
    expect(tabIds(undefined)).toBeNull()
  })

  it("keeps a full tab of order ids under 8 KB of address", () => {
    const ids = Array.from({ length: TAB_ID_BUDGET }, () => "order_01M8S8NCMCQ9QM8CT67CYCH2EH")
    const query = ids.map((id, i) => `id%5B${i}%5D=${id}`).join("&")
    expect(query.length).toBeLessThan(7000)
  })
})
