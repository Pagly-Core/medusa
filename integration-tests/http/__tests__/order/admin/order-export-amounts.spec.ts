import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/utils"
import { csv2json } from "json-2-csv"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"
import { createOrderSeeder } from "../../fixtures/order"

jest.setTimeout(300000)

type Row = Record<string, any>

const IVA = [{ code: "iva", rate: 22 }]

/** Three kits at 1.290, less 10%, sent for 390: made-up amounts. */
const kits = (taxesIn: boolean, off = 387) => ({
  currency_code: "uyu",
  email: "buyer@test.com",
  items: [
    {
      title: "Kit",
      quantity: 3,
      unit_price: 1290,
      is_tax_inclusive: taxesIn,
      tax_lines: IVA,
      adjustments: off
        ? [{ code: "OFF", amount: off, is_tax_inclusive: taxesIn }]
        : [],
    },
  ],
  shipping_methods: [
    { name: "Envío", amount: 390, is_tax_inclusive: taxesIn, tax_lines: IVA },
  ],
})

const credit = (reference: string, amount: number) => ({
  reference,
  reference_id: `${reference}_1`,
  amount,
})

const DIGITS = { uyu: 2, usd: 2, crc: 2, clp: 0 }

/** What the file's own columns come to, in the currency's smallest unit. */
const added = (row: Row) => {
  const unit = 10 ** DIGITS[row["Currency Code"]]
  const inUnits = (column: string) => {
    const amount = Number(row[column] || 0) * unit
    // No amount has more decimals than its currency.
    expect({ column, amount }).toEqual({
      column,
      amount: expect.closeTo(Math.round(amount), 6),
    })
    return Math.round(amount)
  }

  return {
    columns:
      inUnits("Subtotal") +
      inUnits("Shipping Total") -
      inUnits("Discount Total") +
      (row["Tax Included"] ? 0 : inUnits("Tax Total")) -
      inUnits("Gift Card Total") -
      inUnits("Store Credit Total") +
      inUnits("Adjustments Total"),
    total: inUnits("Total"),
  }
}

const expectToAddUp = (row: Row) => {
  const { columns, total } = added(row)
  expect(columns).toBe(total)
}

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api }) => {
    describe("the amounts of the orders' export", () => {
      let files

      beforeEach(async () => {
        const container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)
        files = jest.spyOn(container.resolve(Modules.FILE), "getUploadStream")
      })
      afterEach(() => files.mockRestore())

      const place = async (order: Record<string, unknown>) =>
        (await getContainer().resolve(Modules.ORDER).createOrders(order as any))
          .id

      /** Pressed as the admin's button does it: its file, row by row. */
      const exported = async () => {
        await api.post("/admin/orders/export", {}, adminHeaders)
        const { fileKey, promise } = await files.mock.results.at(-1).value
        await promise

        const csv = await getContainer()
          .resolve(Modules.FILE)
          .getAsBuffer(fileKey)

        return csv2json(csv.toString("utf-8")) as Row[]
      }
      const rowOf = async (order: Record<string, unknown>) => {
        const id = await place(order)
        return (await exported()).find(({ Order_ID }) => Order_ID === id)!
      }

      it("has every amount with its taxes when the prices include them, as the order's page", async () => {
        const row = await rowOf(kits(true))

        expect(row).toEqual(
          expect.objectContaining({
            Subtotal: 3870,
            "Shipping Total": 390,
            "Discount Total": 387,
            "Tax Total": 698.41,
            "Tax Included": true,
            Total: 3873,
          })
        )
        expectToAddUp(row)
      })

      it("has them apart when the prices don't", async () => {
        const row = await rowOf(kits(false))

        expect(row).toEqual(
          expect.objectContaining({
            Subtotal: 3870,
            "Shipping Total": 390,
            "Discount Total": 387,
            "Tax Total": 852.06,
            "Tax Included": false,
            Total: 4725.06,
          })
        )
        expectToAddUp(row)
      })

      const cases: [string, () => Record<string, unknown>][] = [
        ["a fixed discount", () => kits(true, 333.33)],
        ["a fixed discount, taxes apart", () => kits(false, 333.33)],
        [
          "amounts with cents, taxes apart",
          () => ({
            currency_code: "usd",
            items: [
              {
                title: "Mug",
                quantity: 7,
                unit_price: 10.01,
                tax_lines: IVA,
                adjustments: [{ code: "THIRD", amount: 23.1231 }],
              },
              {
                title: "Tray",
                quantity: 1,
                unit_price: 3.33,
                tax_lines: IVA,
                adjustments: [{ code: "THIRD", amount: 1.0989 }],
              },
            ],
            shipping_methods: [
              { name: "Mail", amount: 4.95, tax_lines: IVA },
            ],
          }),
        ],
        [
          "half a cent off and half a cent left",
          () => ({
            currency_code: "usd",
            items: [
              {
                title: "Mug",
                quantity: 1,
                unit_price: 12.95,
                is_tax_inclusive: true,
                tax_lines: IVA,
                adjustments: [
                  { code: "TEN", amount: 1.295, is_tax_inclusive: true },
                ],
              },
            ],
          }),
        ],
        [
          "free shipping",
          () => {
            const order = kits(true, 0)
            const [method] = order.shipping_methods
            return {
              ...order,
              shipping_methods: [
                {
                  ...method,
                  adjustments: [
                    { code: "FREE", amount: 390, is_tax_inclusive: true },
                  ],
                },
              ],
            }
          },
        ],
        [
          "a gift card and store credit",
          () => ({
            ...kits(true),
            credit_lines: [
              credit("gift-card", 1000.4),
              credit("store-credit", 840),
            ],
          }),
        ],
        [
          "a refund without a return and what the store paid",
          () => ({
            ...kits(true),
            credit_lines: [
              credit("payment_collection", 676.23),
              credit("pagly_return_covered", 150),
              credit("refund", -50),
            ],
          }),
        ],
        [
          "a product with its taxes in and a shipping with them apart",
          () => ({
            ...kits(true),
            shipping_methods: kits(false).shipping_methods,
          }),
        ],
        [
          "a currency without cents",
          () => ({
            currency_code: "clp",
            items: [
              {
                title: "Taza",
                quantity: 1,
                unit_price: 19990,
                tax_lines: [{ code: "iva", rate: 19 }],
                adjustments: [{ code: "TEN", amount: 1999 }],
              },
            ],
          }),
        ],
      ]

      it.each(cases)("adds up to the total with %s", async (_, order) => {
        const row = await rowOf(order())

        expectToAddUp(row)
        // Not by leaving everything out.
        expect(row.Subtotal).toBeGreaterThan(0)
      })

      it("keeps the cents of a currency the order's page writes with them", async () => {
        const row = await rowOf({
          currency_code: "crc",
          items: [{ title: "Taza", quantity: 1, unit_price: 1506.09 }],
          credit_lines: [credit("payment_collection", 100.25)],
        })

        expect(row).toEqual(
          expect.objectContaining({
            Subtotal: 1506.09,
            "Adjustments Total": -100.25,
            Total: 1405.84,
          })
        )
        expectToAddUp(row)
      })

      it("keeps the taxes in with a way to ship that costs nothing, as a return's can be", async () => {
        const order = kits(true)
        const row = await rowOf({
          ...order,
          shipping_methods: [
            ...order.shipping_methods,
            { name: "Devolución", amount: 0, is_tax_inclusive: false },
          ],
        })

        expect(row).toEqual(
          expect.objectContaining({
            Subtotal: 3870,
            "Tax Included": true,
            Total: 3873,
          })
        )
        expectToAddUp(row)
      })

      it("says what store credit paid and what else changed the total, each apart", async () => {
        const row = await rowOf({
          ...kits(true),
          credit_lines: [
            credit("gift-card", 1000),
            credit("store-credit", 840),
            // Given back without a return, and a unit the store paid for.
            credit("payment_collection", 676.23),
            credit("pagly_return_covered", 150),
          ],
        })

        expect(row).toEqual(
          expect.objectContaining({
            "Gift Card Total": 1000,
            "Store Credit Total": 840,
            "Adjustments Total": -826.23,
            Total: 1206.77,
          })
        )
      })

      it("adds up with a payment refunded in part", async () => {
        const { order } = await createOrderSeeder({
          api,
          container: getContainer(),
        })
        const [payment] = order.payment_collections[0].payments
        await api.post(`/admin/payments/${payment.id}/capture`, {}, adminHeaders)
        await api.post(
          `/admin/payments/${payment.id}/refund`,
          { amount: 30.55 },
          adminHeaders
        )

        const [row] = await exported()

        expect(row["Refunded Total"]).toBe(30.55)
        expect(row["Adjustments Total"]).toBe(-30.55)
        expectToAddUp(row)
      })

      it("adds up in each currency of the same file", async () => {
        await place(kits(true))
        await place({ ...kits(false, 0), currency_code: "usd" })

        const rows = await exported()

        expect(rows.map((row) => row["Currency Code"]).sort()).toEqual([
          "usd",
          "uyu",
        ])
        rows.forEach(expectToAddUp)
      })

      it("writes nothing for a fraction of a cent", async () => {
        const row = await rowOf({
          currency_code: "uyu",
          items: [{ title: "Dust", quantity: 1, unit_price: 0.0009999 }],
        })

        expect(row.Total).toBe(0)
        expect(row.Subtotal).toBe(0)
      })
    })
  },
})
