import { MedusaContainer } from "@medusajs/framework"
import { asValue, createContainer } from "@medusajs/framework/awilix"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  createWorkflow,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { prepareOrderComputeActionContextStep } from "../prepare-order-compute-action-context"

/**
 * Pagly: a product's collections come from the collection-sources plugin's
 * read-only link `product.collection_memberships` (product.collection_id is
 * retired), so the order-edit promotion context must carry them for a
 * `items.product.collection_memberships.collection_id` rule to match. The HTTP
 * suite runs without that plugin, so this spec stands in for its collection
 * case.
 */
const products = [
  {
    id: "prod_winter",
    collection_memberships: [
      { collection_id: "pcol_winter" },
      { collection_id: "pcol_sale" },
    ],
    tags: [{ id: "ptag_wool" }],
    categories: [{ id: "pcat_coats" }],
    type_id: "ptyp_outer",
  },
  {
    id: "prod_plain",
    collection_memberships: [],
    tags: [],
    categories: [],
    type_id: null,
  },
]

const buildContainer = (graph: jest.Mock) => {
  const container = createContainer() as unknown as MedusaContainer
  container.register({
    [ContainerRegistrationKeys.QUERY]: asValue({ graph }),
  })
  return container
}

let workflowSeq = 0
const run = async (container: MedusaContainer, input: any) => {
  const workflow = createWorkflow(
    `prepare-order-compute-action-context-${++workflowSeq}`,
    (data: any) =>
      new WorkflowResponse(prepareOrderComputeActionContextStep(data))
  )
  const { result } = await workflow(container).run({ input })
  return result as any
}

const order = {
  id: "order_1",
  currency_code: "usd",
  customer_id: "cus_1",
  region_id: "reg_1",
  sales_channel_id: "sc_1",
  email: "ana@example.com",
  items: [],
  shipping_methods: [],
}

const previewedOrder = {
  id: "order_1",
  currency_code: "usd",
  items: [
    { id: "ordli_1", product_id: "prod_winter", quantity: 1 },
    { id: "ordli_2", product_id: "prod_plain", quantity: 1 },
  ],
  shipping_methods: [],
}

describe("prepareOrderComputeActionContextStep", () => {
  it("asks for every product's collection memberships, not collection_id", async () => {
    const graph = jest.fn(async ({ entity }) => ({
      data: entity === "product" ? products : [],
    }))

    await run(buildContainer(graph), { order, previewedOrder })

    const productQuery = graph.mock.calls
      .map(([q]) => q)
      .find((q) => q.entity === "product")

    expect(productQuery.fields).toContain(
      "collection_memberships.collection_id"
    )
    expect(productQuery.fields).not.toContain("collection_id")
    expect(productQuery.filters).toEqual({
      id: ["prod_winter", "prod_plain"],
    })
  })

  it("puts each item's collection memberships on its product", async () => {
    const graph = jest.fn(async ({ entity }) => ({
      data: entity === "product" ? products : [],
    }))

    const context = await run(buildContainer(graph), { order, previewedOrder })

    expect(context.items).toEqual([
      expect.objectContaining({
        id: "ordli_1",
        product: {
          id: "prod_winter",
          collection_memberships: [
            { collection_id: "pcol_winter" },
            { collection_id: "pcol_sale" },
          ],
          tags: [{ id: "ptag_wool" }],
          categories: [{ id: "pcat_coats" }],
          type_id: "ptyp_outer",
        },
      }),
      expect.objectContaining({
        id: "ordli_2",
        product: expect.objectContaining({
          id: "prod_plain",
          collection_memberships: [],
        }),
      }),
    ])
  })
})
