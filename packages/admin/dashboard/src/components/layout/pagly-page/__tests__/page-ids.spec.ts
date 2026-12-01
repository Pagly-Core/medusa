import { describe, expect, it } from "vitest"

import { pageOfIds } from "../page-ids"

describe("pageOfIds", () => {
  const ids = Array.from({ length: 45 }, (_, i) => `id_${i}`)

  it("asks for the page's ids only, from the start", () => {
    expect(pageOfIds(ids, undefined, 20)).toEqual({ id: ids.slice(0, 20), offset: 0 })
    expect(pageOfIds(ids, 40, 20)).toEqual({ id: ids.slice(40), offset: 0 })
  })

  it("matches nothing for an empty tab or a page past its end", () => {
    expect(pageOfIds([], 0, 20)).toEqual({ id: ["none"], offset: 0 })
    expect(pageOfIds(ids, 60, 20)).toEqual({ id: ["none"], offset: 0 })
  })

  it("leaves the request alone without a tab", () => {
    expect(pageOfIds(undefined, 0, 20)).toBeNull()
  })
})
