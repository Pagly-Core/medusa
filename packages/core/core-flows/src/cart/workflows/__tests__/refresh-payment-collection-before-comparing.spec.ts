import { MedusaContainer } from "@medusajs/framework"
import { asValue, createContainer } from "@medusajs/framework/awilix"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { refreshPaymentCollectionForCartWorkflow } from "../refresh-payment-collection"

/**
 * Pagly: a hook before the refresh reads the cart to compare its total with its payment collection's. A handler
 * there can move a payment to the cart's new total in place (the Pagly card being typed stays); the refresh then
 * reads equal amounts and deletes nothing. Without a move, the refresh replaces the sessions as before.
 */

type Harness = ReturnType<typeof buildHarness>

function buildHarness() {
  const trace: string[] = []
  const cart = {
    id: "cart_1",
    region_id: "reg_1",
    currency_code: "uyu",
    total: 7280,
    raw_total: 7280,
    payment_collection: {
      id: "pay_col_1",
      amount: 6995,
      raw_amount: 6995,
      currency_code: "uyu",
      payment_sessions: [{ id: "payses_1" }],
    },
  }

  const graph = jest.fn(async ({ entity }: { entity: string }) => {
    trace.push(`read:${entity}`)
    return { data: entity === "cart" ? [JSON.parse(JSON.stringify(cart))] : [] }
  })

  const payment = {
    updatePaymentCollections: jest.fn(async (selector: any, update: any) => {
      trace.push("payment:update-collection")
      cart.payment_collection.amount = update.amount
      cart.payment_collection.raw_amount = update.amount
      return [cart.payment_collection]
    }),
    listPaymentCollections: jest.fn(async () => [{ ...cart.payment_collection }]),
    listPaymentSessions: jest.fn(async ({ id }: { id: string[] }) =>
      id.map((sessionId) => ({ id: sessionId, provider_id: "pp_pagly_pagly", data: {} }))
    ),
    deletePaymentSession: jest.fn(async (id: string) => {
      trace.push(`payment:delete-session:${id}`)
    }),
  }

  const container = createContainer() as unknown as MedusaContainer
  container.register({
    [ContainerRegistrationKeys.QUERY]: asValue({ graph }),
    [ContainerRegistrationKeys.LOGGER]: asValue({
      warn: jest.fn(),
      error: jest.fn(),
      info: jest.fn(),
      debug: jest.fn(),
    }),
    [Modules.PAYMENT]: asValue(payment),
    [Modules.LOCKING]: asValue({
      acquire: jest.fn(async () => void 0),
      release: jest.fn(async () => void 0),
    }),
  })

  return { container, cart, trace, payment }
}

describe("refreshPaymentCollectionForCartWorkflow: before comparing amounts (Pagly)", () => {
  let handler: ((input: any, harness: Harness) => Promise<void>) | undefined
  let current: Harness | undefined
  const inputs: unknown[] = []

  beforeAll(() => {
    ;(refreshPaymentCollectionForCartWorkflow.hooks as any).beforeComparingAmounts?.(
      async (input: unknown) => {
        inputs.push(input)
        current!.trace.push("hook:beforeComparingAmounts")
        if (handler) {
          await handler(input, current!)
        }
        return new StepResponse(undefined, null)
      }
    )
  })

  afterEach(() => {
    handler = undefined
    current = undefined
    inputs.length = 0
  })

  const run = async (harness: Harness, input: Record<string, unknown>) => {
    current = harness
    await refreshPaymentCollectionForCartWorkflow(harness.container).run({ input })
  }

  it("offers the hook", () => {
    expect(typeof (refreshPaymentCollectionForCartWorkflow.hooks as any).beforeComparingAmounts).toBe(
      "function"
    )
  })

  it("runs the hook before the cart is read, with the cart's id", async () => {
    const harness = buildHarness()
    await run(harness, { cart_id: "cart_1" })

    expect(harness.trace.indexOf("hook:beforeComparingAmounts")).toBeGreaterThanOrEqual(0)
    expect(harness.trace.indexOf("hook:beforeComparingAmounts")).toBeLessThan(
      harness.trace.indexOf("read:cart")
    )
    expect(inputs).toEqual([{ cart_id: "cart_1" }])
  })

  it("hands the hook the cart's id when the refresh is given the cart", async () => {
    const harness = buildHarness()
    await run(harness, { cart: { id: "cart_1", payment_collection: { id: "pay_col_1" } } })

    expect(inputs).toEqual([{ cart_id: "cart_1" }])
  })

  it("keeps the sessions when the hook moved the payment to the cart's total", async () => {
    const harness = buildHarness()
    handler = async (_input, h) => {
      // What a provider's in-place move leaves: the collection at the cart's total.
      h.cart.payment_collection.amount = h.cart.total
      h.cart.payment_collection.raw_amount = h.cart.raw_total
    }
    await run(harness, { cart_id: "cart_1" })

    expect(harness.payment.deletePaymentSession).not.toHaveBeenCalled()
    expect(harness.payment.updatePaymentCollections).not.toHaveBeenCalled()
  })

  it("replaces the sessions as before when the hook moved nothing", async () => {
    const harness = buildHarness()
    await run(harness, { cart_id: "cart_1" })

    expect(harness.payment.deletePaymentSession).toHaveBeenCalledWith("payses_1")
    expect(harness.payment.updatePaymentCollections).toHaveBeenCalledWith(
      { id: "pay_col_1" },
      expect.objectContaining({ amount: 7280 })
    )
  })
})
