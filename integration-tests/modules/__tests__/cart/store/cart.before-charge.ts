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

      beforeAll(async () => {
        appContainer = getContainer()
        cartModule = appContainer.resolve(Modules.CART)
        paymentModule = appContainer.resolve(Modules.PAYMENT)
        ;(completeCartWorkflow.hooks as any).beforeCharge(
          async ({ input }, { container }) => {
            if (!mark) {
              return
            }
            const carts = container.resolve(Modules.CART) as ICartModuleService
            const cart = await carts.retrieveCart(input.id, {
              select: ["id", "metadata"],
            })
            await carts.updateCarts([
              {
                id: input.id,
                metadata: { ...(cart.metadata ?? {}), charge_sent: "yes" },
              },
            ])
          }
        )
      })

      afterEach(() => {
        mark = false
        jest.restoreAllMocks()
      })

      const payingCart = async (metadata?: Record<string, unknown>) => {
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
        expect(after.metadata).toEqual({ charge_sent: "yes" })
      })

      it("keeps the handler's key next to the cart's own metadata", async () => {
        const cart = await payingCart({ copy_of: "cart_0" })
        await completeWithDeclinedCharge(cart.id)

        const after = await stored(cart.id)
        expect(after.completed_at).toBeNull()
        expect(after.metadata).toEqual({ copy_of: "cart_0", charge_sent: "yes" })
      })
    })
  },
})
