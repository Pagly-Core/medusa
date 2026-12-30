import { lowerReservations } from "../reservations"

describe("lowerReservations", () => {
  const reservation = (
    id: string,
    inventory_item_id: string,
    quantity = 3
  ) => ({
    id,
    inventory_item_id,
    location_id: "sloc_1",
    quantity,
  })
  const kit = {
    inventory_items: [
      { inventory_item_id: "cup", required_quantity: 1 },
      { inventory_item_id: "plate", required_quantity: 2 },
    ],
  }
  const lower = (reservations: ReturnType<typeof reservation>[]) =>
    lowerReservations(reservations, kit, 2)?.map(({ id, quantity, freed }) => [
      id,
      Number(quantity),
      Number(freed.raw_quantity),
    ])

  it("leaves each piece what the quantity takes of it, and frees the rest", () => {
    expect(
      lower([reservation("a", "plate", 6), reservation("b", "cup")])
    ).toEqual([
      ["b", 2, 1],
      ["a", 4, 2],
    ])
  })

  it("doesn't choose among several of one piece, nor lose one of another", () => {
    const both = [reservation("a", "plate", 6), reservation("b", "cup")]

    expect(lower([...both, reservation("c", "cup")])).toBeUndefined()
    expect(lower([...both, reservation("c", "spoon")])).toBeUndefined()
    expect(lower([reservation("b", "cup")])).toBeUndefined()
  })
})
