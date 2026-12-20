import { MedusaContainer } from "@medusajs/framework"
import { asValue, createContainer } from "@medusajs/framework/awilix"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import { createOrderFulfillmentWorkflow } from "../create-fulfillment"

/**
 * Pagly: which shipping option, provider and location a fulfillment uses
 * (Pagly-Core/pagly-app#1219). An order where nothing ships (decided
 * 2026-11-23) has no shipping method and is fulfilled with a location alone;
 * one that ships needs an option, from the request or the order.
 */

const STOP = "stopped after createFulfillment"

const line = (id: string, requiresShipping: boolean) => ({
  id,
  title: id,
  quantity: 1,
  requires_shipping: requiresShipping,
  variant: {
    id: `variant_${id}`,
    product: { id: `prod_${id}`, shipping_profile: requiresShipping ? { id: "sp_default" } : null },
    inventory_items: [],
  },
})

const options: Record<string, any> = {
  so_home: {
    id: "so_home",
    provider_id: "carrier_ues",
    shipping_profile_id: "sp_default",
    service_zone: { fulfillment_set: { type: "shipping", location: { id: "sloc_deposito" } } },
  },
}

const setup = (order: Record<string, unknown>) => {
  const queried: { entryPoint?: string; variables?: any }[] = []
  const created: any[] = []

  const remoteQuery = jest.fn(async (config: { entryPoint?: string; variables?: any }) => {
    queried.push(config)
    switch (config.entryPoint) {
      case "shipping_options":
      case "shipping_option": {
        const option = options[config.variables?.id]
        return option ? [option] : []
      }
      case "stock_location":
      case "stock_locations":
        return [{ id: config.variables?.id ?? "sloc_1", name: "Depósito" }]
      default:
        return []
    }
  })

  const container = createContainer() as unknown as MedusaContainer
  container.register({
    [ContainerRegistrationKeys.REMOTE_QUERY]: asValue(remoteQuery),
    [ContainerRegistrationKeys.QUERY]: asValue({
      graph: jest.fn(async ({ entity }: { entity: string }) => ({
        data:
          entity === "order"
            ? [{ id: "order_1", status: "pending", shipping_address: null, ...order }]
            : [],
      })),
    }),
    [Modules.FULFILLMENT]: asValue({
      createFulfillment: jest.fn(async (data: any) => {
        created.push(data)
        throw new Error(STOP)
      }),
    }),
  })

  const optionReads = () =>
    queried.filter((config) => config.entryPoint?.startsWith("shipping_option"))

  return { container, created, optionReads }
}

/** What the run failed with: the workflow engine hands errors on serialized, not as instances. */
const fulfil = (container: MedusaContainer, input: Record<string, unknown>) =>
  createOrderFulfillmentWorkflow(container)
    .run({ input: { order_id: "order_1", ...input } as any, throwOnError: true })
    .then(
      () => null,
      (caught: { message?: string; type?: string }) => caught
    )

describe("createOrderFulfillmentWorkflow: the shipping option (pagly-app#1219)", () => {
  it("fulfils an order where nothing ships with its location and the manual provider, reading no option", async () => {
    const { container, created, optionReads } = setup({
      items: [line("oli_taller", false)],
      shipping_methods: [],
    })

    const failed = await fulfil(container, {
      items: [{ id: "oli_taller", quantity: 1 }],
      location_id: "sloc_1",
    })

    expect(failed?.message).toBe(STOP)

    expect(created).toHaveLength(1)
    expect(created[0]).toMatchObject({
      location_id: "sloc_1",
      provider_id: "manual_manual",
      requires_shipping: false,
    })
    expect(created[0].shipping_option_id ?? null).toBeNull()
    expect(optionReads()).toEqual([])
  })

  it("lends no method's data to a fulfillment where nothing ships", async () => {
    const { container, created } = setup({
      items: [line("oli_taller", false)],
      shipping_methods: [{ id: "sm_1", shipping_option_id: null, data: { service: "ues" } }],
    })

    const failed = await fulfil(container, {
      items: [{ id: "oli_taller", quantity: 1 }],
      location_id: "sloc_1",
    })

    expect(failed?.message).toBe(STOP)
    expect(created[0].data ?? null).toBeNull()
  })

  it("fulfils only the lines that don't ship of an order with a carrier's method, without the carrier", async () => {
    const { container, created, optionReads } = setup({
      items: [line("oli_cushion", true), line("oli_taller", false)],
      shipping_methods: [{ id: "sm_1", shipping_option_id: "so_home", data: { service: "ues" } }],
    })

    const failed = await fulfil(container, {
      items: [{ id: "oli_taller", quantity: 1 }],
      location_id: "sloc_1",
    })

    expect(failed?.message).toBe(STOP)
    expect(created[0]).toMatchObject({
      location_id: "sloc_1",
      provider_id: "manual_manual",
      requires_shipping: false,
    })
    expect(created[0].shipping_option_id ?? null).toBeNull()
    expect(created[0].data ?? null).toBeNull()
    expect(optionReads()).toEqual([])
  })

  it("refuses an order whose items ship when neither the request nor the order names an option", async () => {
    const { container, created } = setup({
      items: [line("oli_cushion", true)],
      shipping_methods: [],
    })

    const error = await fulfil(container, {
      items: [{ id: "oli_cushion", quantity: 1 }],
      location_id: "sloc_1",
    })

    expect(error?.type).toBe(MedusaError.Types.INVALID_DATA)
    expect(error?.message).toMatch(/shipping option/i)
    expect(created).toEqual([])
  })

  it("takes the order's method that names an option, not just the first", async () => {
    const { container, created } = setup({
      items: [line("oli_cushion", true)],
      shipping_methods: [
        { id: "sm_1", shipping_option_id: null, data: {} },
        { id: "sm_2", shipping_option_id: "so_home", data: { service: "ues" } },
      ],
    })

    const failed = await fulfil(container, { items: [{ id: "oli_cushion", quantity: 1 }] })

    expect(failed?.message).toBe(STOP)

    expect(created[0]).toMatchObject({
      shipping_option_id: "so_home",
      provider_id: "carrier_ues",
      location_id: "sloc_deposito",
      data: { service: "ues" },
    })
  })
})
