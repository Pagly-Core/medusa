import { MedusaContainer } from "@medusajs/framework"
import { asValue, createContainer } from "@medusajs/framework/awilix"
import { MathBN, MedusaError, Modules } from "@medusajs/framework/utils"
import { confirmVariantInventoryWorkflow } from ".."

/** `ring`, and `pack`, which has two rings in it, over the same stock. */
const run = async (
  stock: Record<string, number>,
  items: Record<string, unknown>[],
  packSettings = {}
) => {
  const confirmInventory = jest.fn(
    async (_: string, locationIds: string[], quantity: any) =>
      MathBN.gte(
        locationIds.reduce((sum, id) => sum + stock[id], 0),
        quantity
      )
  )
  const container = createContainer() as unknown as MedusaContainer
  container.register({ [Modules.INVENTORY]: asValue({ confirmInventory }) })

  const variant = (id: string, required_quantity: number, settings = {}) => ({
    id,
    manage_inventory: true,
    inventory_items: [
      {
        variant_id: id,
        inventory_item_id: "ii_ring",
        required_quantity,
        inventory: {
          location_levels: Object.entries(stock).map(([location_id, n]) => ({
            location_id,
            stocked_quantity: n,
            reserved_quantity: 0,
            stock_locations: [
              { id: location_id, sales_channels: [{ id: "sc_1" }] },
            ],
          })),
        },
      },
    ],
    ...settings,
  })

  const { errors } = await confirmVariantInventoryWorkflow(container).run({
    input: {
      sales_channel_id: "sc_1",
      variants: [variant("ring", 1), variant("pack", 2, packSettings)],
      items,
    } as any,
    throwOnError: false,
  })

  return errors.map(({ error }) => error)
}

const refused = [
  expect.objectContaining({
    type: MedusaError.Types.NOT_ALLOWED,
    code: MedusaError.Codes.INSUFFICIENT_INVENTORY,
    message: "Some variant does not have the required inventory",
  }),
]

const rings = (...quantities: number[]) =>
  quantities.map((quantity) => ({ variant_id: "ring", quantity }))
const pack = (quantity: number) => ({ variant_id: "pack", quantity })

describe("confirmVariantInventoryWorkflow: lines that share stock", () => {
  it.each([
    ["two lines of one variant, over the stock", { a: 3 }, rings(2, 2), true],
    ["two lines of one variant, exactly it", { a: 4 }, rings(2, 2), false],
    [
      "a pack and its part, over the stock",
      { a: 2 },
      [...rings(1), pack(1)],
      true,
    ],
    [
      "a pack and its part, exactly it",
      { a: 3 },
      [...rings(1), pack(1)],
      false,
    ],
    ["two lines, each in its own location", { a: 2, b: 2 }, rings(2, 2), false],
    [
      "a line that fits nowhere after the first",
      { a: 3, b: 2 },
      rings(3, 3),
      true,
    ],
    [
      "fractions that are exactly the stock",
      { a: 0.3 },
      rings(0.1, 0.2),
      false,
    ],
  ])("%s", async (_, stock, items, isRefused) => {
    expect(await run(stock as any, items)).toEqual(isRefused ? refused : [])
  })

  it("doesn't count a line that allows a backorder against another", async () => {
    const backorder = { allow_backorder: true }

    expect(await run({ a: 1 }, [...rings(1), pack(5)], backorder)).toEqual([])
    expect(await run({ a: 1 }, [pack(5), ...rings(1)], backorder)).toEqual([])
    expect(await run({ a: 1 }, [pack(5), ...rings(2)], backorder)).toEqual(
      refused
    )
  })

  it("doesn't count a line that is itself sold without stock", async () => {
    const [line] = rings(5)
    const without = { ...line, allow_backorder: true }

    expect(await run({ a: 3 }, [without, ...rings(1, 2)])).toEqual([])
    expect(await run({ a: 3 }, [...rings(1, 2), without])).toEqual([])
    expect(await run({ a: 3 }, [without, ...rings(2, 2)])).toEqual(refused)
  })
})
