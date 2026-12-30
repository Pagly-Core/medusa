import { ChangeActionType } from "@medusajs/framework/utils"
import { getNetChanges } from "../net-changes"

const { PROMOTION_ADD, PROMOTION_REMOVE, SHIPPING_UPDATE } = ChangeActionType

describe("getNetChanges", () => {
  it("gives the first and last action on each thing, by the order they were done in", () => {
    const action = (ordering: number, name: string, reference_id: string) =>
      ({ ordering, action: name, reference_id } as any)
    const [added, removed, addedAgain, other, shipping] = [
      action(2, PROMOTION_ADD, "promo_1"),
      action(3, PROMOTION_REMOVE, "promo_1"),
      action(10, PROMOTION_ADD, "promo_1"),
      action(4, PROMOTION_REMOVE, "promo_2"),
      action(1, SHIPPING_UPDATE, "ordsm_1"),
    ]
    const actions = [addedAgain, other, shipping, removed, added]

    expect(getNetChanges(actions, [PROMOTION_ADD, PROMOTION_REMOVE])).toEqual([
      { id: "promo_1", first: added, last: addedAgain },
      { id: "promo_2", first: other, last: other },
    ])
    expect(actions[0]).toBe(addedAgain)
  })

  it("gives nothing for an edit with no actions", () => {
    expect(getNetChanges(undefined, [SHIPPING_UPDATE])).toEqual([])
  })
})
