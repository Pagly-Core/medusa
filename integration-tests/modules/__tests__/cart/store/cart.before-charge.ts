import {
  addToCartWorkflow,
  completeCartWorkflow,
  createPaymentCollectionForCartWorkflow,
  createPaymentSessionsWorkflow,
} from "@medusajs/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  ICartModuleService,
  IPaymentModuleService,
  IRegionModuleService,
  ISalesChannelModuleService,
} from "@medusajs/types"
import { Modules } from "@medusajs/utils"
import { linkRegionPaymentProviders } from "../../../../helpers/link-region-payment-providers"

jest.setTimeout(200000)

/**
 * Pagly: what a `beforeCharge` handler writes to the cart's metadata (the
 * storefront plugin's charge mark) outlives a failed authorize. The undo of
 * the step that set `completed_at` used to put the cart's whole metadata back
 * as it was before, which wiped the handler's key; the cart's `completed_at`
 * is still undone.
 */
medusaIntegrationTestRunner({
  env: {},
  testSuite: ({ getContainer }) => {
    describe("completeCartWorkflow: a failed authorize after beforeCharge (Pagly)", () => {
      let appContainer
      let cartModule: ICartModuleService
      let paymentModule: IPaymentModuleService
      let mark = false
      // The carts the handler ran for, once per call: one per completion attempt that reached the charge.
      const handled: string[] = []

      beforeAll(async () => {
        appContainer = getContainer()
        cartModule = appContainer.resolve(Modules.CART)
        paymentModule = appContainer.resolve(Modules.PAYMENT)
        ;(completeCartWorkflow.hooks as any).beforeCharge(
          async ({ input }, { container }) => {
            if (!mark) {
              return
            }
            handled.push(input.id)
            const attempt = handled.filter((id) => id === input.id).length
            const carts = container.resolve(Modules.CART) as ICartModuleService
            const cart = await carts.retrieveCart(input.id, {
              select: ["id", "metadata"],
            })
            await carts.updateCarts([
              {
                id: input.id,
                metadata: { ...(cart.metadata ?? {}), charge_sent: "yes", attempt },
              },
            ])
          }
        )
      })

      afterEach(() => {
        mark = false
        jest.restoreAllMocks()
      })

      const payingCart = async (
        metadata?: Record<string, unknown>,
        { session = true }: { session?: boolean } = {}
      ) => {
        const salesChannel = await (
          appContainer.resolve(Modules.SALES_CHANNEL) as ISalesChannelModuleService
        ).createSalesChannels({ name: "Webshop" })
        const region = await (
          appContainer.resolve(Modules.REGION) as IRegionModuleService
        ).createRegions({ name: "US", currency_code: "usd" })
        await linkRegionPaymentProviders(appContainer, region.id)

        const cart = await cartModule.createCarts({
          currency_code: "usd",
          sales_channel_id: salesChannel.id,
          region_id: region.id,
          ...(metadata ? { metadata } : {}),
        })
        await addToCartWorkflow(appContainer).run({
          input: {
            cart_id: cart.id,
            items: [
              {
                title: "Taza",
                requires_shipping: false,
                is_discountable: false,
                is_tax_inclusive: false,
                unit_price: 3000,
                quantity: 1,
              },
            ],
          },
        })
        await createPaymentCollectionForCartWorkflow(appContainer).run({
          input: { cart_id: cart.id },
        })
        if (!session) {
          return cart
        }
        const [collection] = await paymentModule.listPaymentCollections(
          {},
          { order: { created_at: "DESC" }, take: 1 }
        )
        await createPaymentSessionsWorkflow(appContainer).run({
          input: {
            payment_collection_id: collection.id,
            provider_id: "pp_system_default",
            context: {},
            data: {},
          },
        })
        return cart
      }

      const completeWithDeclinedCharge = async (cartId: string) => {
        jest
          .spyOn(paymentModule, "authorizePaymentSession")
          .mockRejectedValueOnce(new Error("Payment declined"))
        mark = true
        const { errors } = await completeCartWorkflow(appContainer).run({
          input: { id: cartId },
          throwOnError: false,
        })
        return errors
      }

      const stored = async (cartId: string) =>
        cartModule.retrieveCart(cartId, {
          select: ["id", "metadata", "completed_at"],
        })

      it("keeps the handler's key when the cart had no metadata", async () => {
        const cart = await payingCart()
        const errors = await completeWithDeclinedCharge(cart.id)

        expect(errors.length).toBeGreaterThan(0)
        expect(paymentModule.authorizePaymentSession).toHaveBeenCalled()
        const after = await stored(cart.id)
        expect(after.completed_at).toBeNull()
        expect(after.metadata).toEqual({ charge_sent: "yes", attempt: 1 })
      })

      it("keeps the handler's key next to the cart's own metadata", async () => {
        const cart = await payingCart({ copy_of: "cart_0" })
        await completeWithDeclinedCharge(cart.id)

        const after = await stored(cart.id)
        expect(after.completed_at).toBeNull()
        expect(after.metadata).toEqual({ copy_of: "cart_0", charge_sent: "yes", attempt: 1 })
      })

      it("never runs for a completion refused before the charge: nothing written, nothing authorized", async () => {
        const cart = await payingCart(undefined, { session: false })
        const authorize = jest.spyOn(paymentModule, "authorizePaymentSession")
        mark = true

        const { errors } = await completeCartWorkflow(appContainer).run({
          input: { id: cart.id },
          throwOnError: false,
        })

        expect(errors.length).toBeGreaterThan(0)
        expect(authorize).not.toHaveBeenCalled()
        expect(handled).not.toContain(cart.id)
        expect((await stored(cart.id)).metadata ?? {}).not.toHaveProperty("charge_sent")
      })

      it("runs again on a retry after a decline, once per attempt, and the retry's write is the one kept", async () => {
        const cart = await payingCart()
        await completeWithDeclinedCharge(cart.id)
        expect((await stored(cart.id)).metadata).toEqual({ charge_sent: "yes", attempt: 1 })
        jest.restoreAllMocks()
        const authorize = jest.spyOn(paymentModule, "authorizePaymentSession")

        const { errors } = await completeCartWorkflow(appContainer).run({
          input: { id: cart.id },
          throwOnError: false,
        })

        expect(errors).toEqual([])
        expect(authorize).toHaveBeenCalledTimes(1)
        expect(handled.filter((id) => id === cart.id)).toHaveLength(2)
        const after = await stored(cart.id)
        expect(after.completed_at).not.toBeNull()
        expect(after.metadata).toEqual({ charge_sent: "yes", attempt: 2 })
      })
    })
  },
})
