import { MedusaContainer } from "@medusajs/framework"
import { asValue, createContainer } from "@medusajs/framework/awilix"
import { mergeMetadata, Modules } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { updateCartsStep } from "../update-carts"

/**
 * Pagly: undoing `updateCartsStep` puts back the cart's `metadata` only when
 * the update wrote `metadata`. A key another step writes later in the same
 * workflow (the storefront plugin's charge mark, written from
 * completeCartWorkflow's `beforeCharge` hook after `updateCartsStep` set
 * `completed_at`) survives a later failure (a declined authorize). The
 * fields the update did write are put back as before.
 */

type CartRow = Record<string, any> & { id: string }

const fakeCartModule = (metadata: Record<string, unknown> | null) => {
  const cart: CartRow = {
    id: "cart_1",
    region_id: "reg_1",
    currency_code: "uyu",
    email: null,
    metadata,
    customer_id: null,
    sales_channel_id: "sc_1",
    completed_at: null,
    shipping_address: null,
    billing_address: null,
  }
  const service = {
    listCarts: jest.fn(async () => [{ ...cart }]),
    listAddresses: jest.fn(async () => []),
    updateAddresses: jest.fn(async () => []),
    deleteAddresses: jest.fn(async () => undefined),
    // Like the real module: a value given replaces the column, but metadata
    // merges by key, "" removes one and null clears it.
    updateCarts: jest.fn(async (data: Record<string, any>[] | Record<string, any>) =>
      [data].flat().map((d) => {
        for (const [key, value] of Object.entries(d)) {
          if (key !== "id" && value !== undefined) {
            cart[key] =
              key === "metadata" && value ? mergeMetadata(cart.metadata ?? {}, value) : value
          }
        }
        return { ...cart }
      })
    ),
  }
  const container = createContainer() as unknown as MedusaContainer
  container.register({ [Modules.CART]: asValue(service) })
  return { cart, container }
}

/** Another step of the workflow writes a key of its own to the cart's metadata. */
const markStep = createStep("mark-cart-metadata", async (_, { container }) => {
  const carts = container.resolve(Modules.CART) as any
  const [cart] = await carts.listCarts({ id: ["cart_1"] })
  await carts.updateCarts([
    { id: "cart_1", metadata: { ...(cart.metadata ?? {}), pagly_charge_submitted: { at: "now" } } },
  ])
  return new StepResponse(undefined)
})

const failStep = createStep("authorize-fails", async () => {
  throw new Error("Payment authorization failed")
})

let seq = 0
const runAndFail = async (container: MedusaContainer, update: Record<string, unknown>, mark: boolean) => {
  const workflow = createWorkflow(`update-carts-metadata-${++seq}`, (input: any) => {
    const updated = updateCartsStep(input)
    if (mark) {
      markStep()
    }
    failStep()
    return new WorkflowResponse(updated)
  })
  const { errors } = await workflow(container).run({
    input: [{ id: "cart_1", ...update }],
    throwOnError: false,
  })
  return errors
}

describe("updateCartsStep's undo and metadata (Pagly)", () => {
  it("keeps a key another step wrote when the cart had no metadata", async () => {
    const { cart, container } = fakeCartModule(null)

    const errors = await runAndFail(container, { completed_at: new Date() }, true)

    expect(errors).toHaveLength(1)
    expect(cart.completed_at).toBeNull()
    expect(cart.metadata).toEqual({ pagly_charge_submitted: { at: "now" } })
  })

  it("keeps a key another step wrote when the cart had metadata", async () => {
    const { cart, container } = fakeCartModule({ pagly_copy_of: "cart_0" })

    await runAndFail(container, { completed_at: new Date() }, true)

    expect(cart.completed_at).toBeNull()
    expect(cart.metadata).toEqual({ pagly_copy_of: "cart_0", pagly_charge_submitted: { at: "now" } })
  })

  it("puts back the keys an update wrote, and keeps one another step wrote since", async () => {
    const { cart, container } = fakeCartModule({ pagly_copy_of: "cart_0", slots: "old", pagly_charge_submitted: "before" })

    await runAndFail(container, { metadata: { slots: "new", other: true } }, true)

    expect(cart.metadata).toEqual({ pagly_copy_of: "cart_0", slots: "old", pagly_charge_submitted: { at: "now" } })
  })

  it("still puts back the metadata an update wrote, whole", async () => {
    const { cart, container } = fakeCartModule({ pagly_copy_of: "cart_0" })

    await runAndFail(container, { email: "ana@example.com", metadata: { other: true } }, false)

    expect(cart.email).toBeNull()
    expect(cart.metadata).toEqual({ pagly_copy_of: "cart_0" })
  })

  it("leaves no key of an update on a cart that had no metadata", async () => {
    const { cart, container } = fakeCartModule(null)

    await runAndFail(container, { metadata: { other: true } }, false)

    expect(cart.metadata).toEqual({})
  })

  it("puts back all the metadata an update cleared", async () => {
    const { cart, container } = fakeCartModule({ pagly_copy_of: "cart_0", slots: "old" })

    await runAndFail(container, { metadata: null }, false)

    expect(cart.metadata).toEqual({ pagly_copy_of: "cart_0", slots: "old" })
  })
})
