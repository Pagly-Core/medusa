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

  it("leaves a sort it can't extend as it is", () => {
    const list = [{ created_at: "DESC" }]
    expect(withIdTiebreak(list)).toBe(list)
  })
})
