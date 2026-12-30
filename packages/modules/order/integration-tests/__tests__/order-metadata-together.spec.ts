import { CreateOrderDTO, IOrderModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { moduleIntegrationTestRunner } from "@medusajs/test-utils"

jest.setTimeout(100000)

/**
 * Pagly: what an order keeps about itself is written a key at a time by
 * whoever hears that it was placed (its delivery day, its discounts' names,
 * what the bank took off), all at the same moment. Each write merges its own
 * keys into what the row holds then, never into what it held when it was read.
 */
moduleIntegrationTestRunner<IOrderModuleService>({
  moduleName: Modules.ORDER,
  testSuite: ({ service, MikroOrmWrapper }) => {
    const ROUNDS = 20
    const KEYS = ["delivery", "labels", "bank", "personal", "wait", "label"]

    const place = async (metadata?: Record<string, unknown>) =>
      (
        await service.createOrders({
          email: "foo@bar.com",
          currency_code: "uyu",
          metadata,
          items: [{ title: "Item 1", quantity: 1, unit_price: 100 }],
        } as CreateOrderDTO)
      ).id

    const metadataOf = async (id: string) =>
      (await service.retrieveOrder(id)).metadata

    describe("an order's metadata, written by several at once", () => {
      it("keeps every key", async () => {
        const lost: string[] = []

        for (let round = 0; round < ROUNDS; round++) {
          const id = await place({ cart: "kept" })

          await Promise.all(
            KEYS.map((key) =>
              service.updateOrders(id, { metadata: { [key]: { round } } })
            )
          )

          const kept = (await metadataOf(id)) ?? {}
          lost.push(
            ...["cart", ...KEYS]
              .filter((key) => !(key in kept))
              .map((key) => `round ${round}: ${key}`)
          )
        }

        expect(lost).toEqual([])
      })

      it("keeps the keys others write while one is removed", async () => {
        const wrong: unknown[] = []

        for (let round = 0; round < ROUNDS; round++) {
          const id = await place({ gone: true })

          await Promise.all([
            service.updateOrders(id, { metadata: { gone: "" } }),
            service.updateOrders(id, { metadata: { delivery: round } }),
            service.updateOrders({ id } as any, { metadata: { bank: round } }),
          ])

          const kept = await metadataOf(id)
          if (
            JSON.stringify(Object.keys(kept ?? {}).sort()) !==
            JSON.stringify(["bank", "delivery"])
          ) {
            wrong.push(kept)
          }
        }

        expect(wrong).toEqual([])
      })

      it("merges into the row as it is, not as its transaction first read it", async () => {
        const id = await place({ delivery: 1, bank: 1 })

        await MikroOrmWrapper.forkManager().transactional(async (manager) => {
          const context = { transactionManager: manager } as any
          await service.retrieveOrder(id, {}, context)

          // Another request, committed in between: one key gone, one new.
          await service.updateOrders(id, { metadata: { bank: "", labels: 2 } })

          // The value the transaction already read: still a write.
          await service.updateOrders(id, { metadata: { bank: 1 } }, context)
          await service.updateOrders(id, { metadata: { wait: 3 } }, context)
        })

        expect(await metadataOf(id)).toEqual({
          delivery: 1,
          bank: 1,
          labels: 2,
          wait: 3,
        })
      })

      it("leaves the row's other columns as another left them", async () => {
        const id = await place()

        await MikroOrmWrapper.forkManager().transactional(async (manager) => {
          const context = { transactionManager: manager } as any
          await service.retrieveOrder(id, {}, context)
          await service.updateOrders(id, { email: "new@bar.com" })
          await service.updateOrders(id, { metadata: { bank: 1 } }, context)
        })

        const order = await service.retrieveOrder(id)
        expect(order.email).toBe("new@bar.com")
        expect(order.metadata).toEqual({ bank: 1 })
      })
    })
  },
})
