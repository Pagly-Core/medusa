import { upsertTaxLinesWorkflow } from "@medusajs/core-flows"
import { createStep, createWorkflow } from "@medusajs/framework/workflows-sdk"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ICartModuleService, ITaxModuleService } from "@medusajs/types"
import { Modules } from "@medusajs/utils"

jest.setTimeout(100000)

const laterStepFails = createStep("later-tax-step-fails", async () => {
  throw new Error("a later step failed")
})

const upsertThenFail = createWorkflow(
  "upsert-tax-lines-then-fail",
  (input: any) => {
    upsertTaxLinesWorkflow.runAsStep({ input })
    laterStepFails()
  }
)

/** When a later step fails, each line and shipping method has the taxes it had. */
medusaIntegrationTestRunner({
  env: {},
  testSuite: ({ getContainer }) => {
    describe("upsertTaxLinesWorkflow: a later step fails", () => {
      let container
      let carts: ICartModuleService
      let taxes: ITaxModuleService

      beforeAll(() => {
        container = getContainer()
        carts = container.resolve(Modules.CART)
        taxes = container.resolve(Modules.TAX)
      })

      afterEach(() => {
        jest.restoreAllMocks()
      })

      const read = async (cartId: string) => {
        const cart = await carts.retrieveCart(cartId, {
          relations: [
            "items",
            "items.tax_lines",
            "shipping_methods",
            "shipping_methods.tax_lines",
          ],
        })
        const taxOf = ({ tax_lines }: any) =>
          (tax_lines ?? []).map(({ id, rate, code, description }) => ({
            id,
            rate: Number(rate),
            code,
            description,
          }))
        const byName = (name: string, list: any[] = []) =>
          Object.fromEntries(list.map((row) => [row[name], taxOf(row)]))

        return {
          items: byName("title", cart.items),
          shipping: byName("name", cart.shipping_methods),
        }
      }

      it("puts back the taxes there were and takes away the new ones", async () => {
        const { id } = await carts.createCarts({
          currency_code: "usd",
          shipping_address: { country_code: "us" },
          items: [
            { quantity: 1, unit_price: 100, title: "Taxed" },
            { quantity: 1, unit_price: 100, title: "New" },
          ],
        })
        await carts.addShippingMethods(id, [
          { name: "Taxed", amount: 10 },
          { name: "New", amount: 10 },
        ])
        const cart = await carts.retrieveCart(id, {
          relations: ["items", "shipping_methods"],
        })
        const old = { code: "old", description: "Old", rate: 10 }
        await carts.addLineItemTaxLines(id, [
          { ...old, item_id: cart.items!.find((i) => i.title === "Taxed")!.id },
        ] as any)
        await carts.addShippingMethodTaxLines(id, [
          {
            ...old,
            shipping_method_id: cart.shipping_methods!.find(
              (m) => m.name === "Taxed"
            )!.id,
          },
        ] as any)
        const before = await read(id)
        const had = [{ ...old, id: expect.any(String) }]
        expect(before).toEqual({
          items: { Taxed: had, New: [] },
          shipping: { Taxed: had, New: [] },
        })

        const now = { code: "now", name: "Now", rate: 22, provider_id: "p" }
        const getTaxLines = jest
          .spyOn(taxes, "getTaxLines")
          // Asked once for the items and once for the shipping methods.
          .mockImplementation((async (lines: any[]) =>
            lines.map((line) => ({
              ...now,
              ...("shipping_option_id" in line
                ? { shipping_line_id: line.id }
                : { line_item_id: line.id }),
            }))) as any)

        const { errors } = await upsertThenFail(container).run({
          input: {
            cart_id: id,
            items: cart.items,
            shipping_methods: cart.shipping_methods,
            force_tax_calculation: true,
          } as any,
          throwOnError: false,
        })

        expect(errors[0].error.message).toBe("a later step failed")
        expect(getTaxLines).toHaveBeenCalled()
        expect(await read(id)).toEqual(before)
      })
    })
  },
})
