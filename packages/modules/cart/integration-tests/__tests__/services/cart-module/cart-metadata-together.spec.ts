import { ICartModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { moduleIntegrationTestRunner } from "@medusajs/test-utils"

jest.setTimeout(100000)

/**
 * Pagly: a checkout writes its cart's metadata from several requests at once
 * (the day to deliver, the installments, the mark of a charge under way).
 * None erases another's key.
 */
moduleIntegrationTestRunner<ICartModuleService>({
  moduleName: Modules.CART,
  testSuite: ({ service }) => {
    const KEYS = ["slots", "installments", "charge", "codes", "card"]

    it("keeps every key several requests write on a cart at once", async () => {
      const lost: string[] = []

      for (let round = 0; round < 20; round++) {
        const [{ id }] = await service.createCarts([{ currency_code: "uyu" }])

        await Promise.all(
          KEYS.map((key) =>
            service.updateCarts(id, { metadata: { [key]: round } })
          )
        )

        const kept = (await service.retrieveCart(id)).metadata ?? {}
        lost.push(
          ...KEYS.filter((key) => !(key in kept)).map(
            (key) => `round ${round}: ${key}`
          )
        )
      }

      expect(lost).toEqual([])
    })

    it("keeps every key when one call writes several carts, in any order", async () => {
      const carts = await service.createCarts([
        { currency_code: "uyu" },
        { currency_code: "uyu" },
      ])
      const ids = carts.map(({ id }) => id)

      for (let round = 0; round < 20; round++) {
        await Promise.all([
          service.updateCarts(
            ids.map((id) => ({ id, metadata: { [`a${round}`]: 1 } }))
          ),
          service.updateCarts(
            [...ids].reverse().map((id) => ({ id, metadata: { [`b${round}`]: 1 } }))
          ),
        ])
      }

      const kept = await service.listCarts({ id: ids })
      expect(kept.map(({ metadata }) => Object.keys(metadata ?? {}).length)).toEqual([40, 40])
    })
  },
})
