import { MedusaContainer } from "@medusajs/framework"
import { asValue, createContainer } from "@medusajs/framework/awilix"
import { mergeMetadata, Modules } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { updateDraftOrderStep } from "../../../draft-order"
import { updateOrdersStep } from "../update-orders"

/**
 * Pagly: undoing `updateOrdersStep` puts back the metadata keys the update
 * wrote and no other: one written since, by whoever else heard of the order,
 * stays as it is.
 */
const fakeOrderModule = (metadata: Record<string, unknown> | null) => {
  const order: Record<string, any> = { id: "order_1", email: "a@b.com", metadata }
  // Like the real module: metadata merges, "" removes a key and null clears it.
  const write = ({ metadata: patch, ...rest }: Record<string, any>) => {
    Object.assign(order, rest)
    if (patch !== undefined) {
      order.metadata = patch && mergeMetadata(order.metadata ?? {}, patch)
    }
    return { ...order }
  }
  const service = {
    // Like the real module: a column that wasn't selected isn't there, and "metadata.key" selects nothing.
    listOrders: jest.fn(async (_: unknown, { select }: { select: string[] }) => [
      Object.fromEntries(Object.entries(order).filter(([key]) => key === "id" || select.includes(key))),
    ]),
    updateOrders: jest.fn(async (target: any, data?: any) =>
      Array.isArray(target) ? target.map(write) : [write({ ...data })]
    ),
  }
  const container = createContainer() as unknown as MedusaContainer
  container.register({ [Modules.ORDER]: asValue(service) })
  return { order, container }
}

const anotherWrites = createStep("another-writes", async (_, { container }) => {
  await (container.resolve(Modules.ORDER) as any).updateOrders([
    { id: "order_1", metadata: { bank: "new", labels: "new" } },
  ])
  return new StepResponse(undefined)
})

const failStep = createStep("fails", async () => {
  throw new Error("Later step failed")
})

let seq = 0
const runAndFail = async (container: MedusaContainer, update: any) => {
  const workflow = createWorkflow(`update-orders-metadata-${++seq}`, (input: any) => {
    const updated = updateOrdersStep(input)
    anotherWrites()
    failStep()
    return new WorkflowResponse(updated)
  })
  const { errors } = await workflow(container).run({
    input: { selector: { id: "order_1" }, update },
    throwOnError: false,
  })
  expect(errors).toHaveLength(1)
}

describe("updateOrdersStep's undo and metadata (Pagly)", () => {
  it("puts back only the keys the update wrote", async () => {
    const { order, container } = fakeOrderModule({ note: "old", bank: "old" })

    await runAndFail(container, {
      email: "c@d.com",
      metadata: { note: "changed", added: true },
    })

    expect(order.email).toBe("a@b.com")
    expect(order.metadata).toEqual({ note: "old", bank: "new", labels: "new" })
  })

  it("leaves metadata alone when the update didn't write it", async () => {
    const { order, container } = fakeOrderModule({ bank: "old" })

    await runAndFail(container, { email: "c@d.com" })

    expect(order.email).toBe("a@b.com")
    expect(order.metadata).toEqual({ bank: "new", labels: "new" })
  })

  it("puts back all the metadata an update cleared", async () => {
    const { order, container } = fakeOrderModule({ note: "old", bank: "old" })

    await runAndFail(container, { metadata: null })

    expect(order.metadata).toEqual({ note: "old", bank: "old", labels: "new" })
  })

  it("and so does a draft's update", async () => {
    const { order, container } = fakeOrderModule({ note: "old", bank: "old" })
    const workflow = createWorkflow("update-draft-metadata", (input: any) => {
      const updated = updateDraftOrderStep(input)
      anotherWrites()
      failStep()
      return new WorkflowResponse(updated)
    })
    const { errors } = await workflow(container).run({
      input: {
        order: { ...order },
        input: {
          email: "c@d.com",
          metadata: { note: "changed", added: true },
        },
      } as any,
      throwOnError: false,
    })

    expect(errors).toHaveLength(1)
    expect(order.email).toBe("a@b.com")
    expect(order.metadata).toEqual({ note: "old", bank: "new", labels: "new" })
  })
})
