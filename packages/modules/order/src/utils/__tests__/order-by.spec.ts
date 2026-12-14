import { withIdTiebreak } from "../order-by"

describe("a list's sort", () => {
  it("sorts by id when none is asked", () => {
    expect(withIdTiebreak(undefined)).toEqual({ id: "ASC" })
  })

  it("breaks ties by id, last, so pages never repeat or skip a row", () => {
    const sorted = withIdTiebreak({ sales_channel_id: "ASC" }) as Record<string, string>
    expect(sorted).toEqual({ sales_channel_id: "ASC", id: "ASC" })
    expect(Object.keys(sorted)).toEqual(["sales_channel_id", "id"])
    expect(withIdTiebreak({ created_at: "DESC" })).toEqual({ created_at: "DESC", id: "ASC" })
  })

  it("keeps an id sort as asked", () => {
    expect(withIdTiebreak({ id: "DESC" })).toEqual({ id: "DESC" })
  })

  it("sorts by id when the sort is empty", () => {
    expect(withIdTiebreak({})).toEqual({ id: "ASC" })
  })

  it("breaks ties by id in a list of sorts too, unless one already sorts by id", () => {
    expect(withIdTiebreak([{ created_at: "DESC" }])).toEqual([{ created_at: "DESC" }, { id: "ASC" }])
    const byId = [{ created_at: "DESC" }, { id: "DESC" }]
    expect(withIdTiebreak(byId)).toBe(byId)
  })
})
