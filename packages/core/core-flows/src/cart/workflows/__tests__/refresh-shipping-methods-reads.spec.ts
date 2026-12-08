import { MedusaContainer } from "@medusajs/framework"
import { asValue, createContainer } from "@medusajs/framework/awilix"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  refreshCartShippingMethodsCartFields,
  refreshCartShippingMethodsWorkflow,
} from "../refresh-cart-shipping-methods"

/**
 * The shipping refresh judges a cart's methods by its items' shipping
 * profiles and the methods' stored amounts. When it reads the cart itself, it
 * reads those alone: no totals, which cost the whole cart's tax lines,
 * adjustments and credit lines to compute.
 */

type Item = { id: string; requires_shipping: boolean; profile: string }
type Method = { id: string; shipping_option_id: string; amount: number; data: Record<string, unknown> }

const OPTIONS: Record<string, { profile: string; amount: number; name: string }> = {
  so_standard: { profile: "sp_default", amount: 500, name: "Standard" },
  so_freight: { profile: "sp_furniture", amount: 1500, name: "Freight" },
}

const asCartItem = (item: Item) => ({
  id: item.id,
  quantity: 1,
  unit_price: 4500,
  subtotal: 4500,
  total: 4500,
  requires_shipping: item.requires_shipping,
  variant: { id: `var_${item.id}`, product: { id: `prod_${item.id}`, shipping_profile: { id: item.profile } } },
})

/** The cart as a read with these fields returns it: only the top-level keys they name. */
const projected = (cart: Record<string, unknown>, fields?: string[]) =>
  fields?.length
    ? Object.fromEntries(
        Object.entries(cart).filter(([key]) => fields.some((field) => field.split(".")[0] === key))
      )
    : cart

/** What the validate hook is given, path by path. */
const hookCarts: any[] = []
refreshCartShippingMethodsWorkflow.hooks.validate(async ({ cart }) => {
  hookCarts.push(cart)
})

/** The cart's fields a validate hook may rely on, whichever way the cart came. */
const HOOK_SHAPE = [
  "id",
  "total",
  "currency_code",
  "region_id",
  "sales_channel_id",
  "shipping_address",
  "items",
  "shipping_methods",
]

const harness = (stored: { items: Item[]; methods: Method[] }) => {
  const updates: any[] = []
  const deletes: string[] = []

  const storedCart = () => ({
    id: "cart_1",
    sales_channel_id: "sc_1",
    region_id: "reg_1",
    currency_code: "uyu",
    completed_at: null,
    item_total: 9000,
    total: 9000,
    shipping_address: { country_code: "uy" },
    items: stored.items.map(asCartItem),
    shipping_methods: stored.methods.map((method) => ({ ...method })),
  })

  const optionRow = (id: string) => ({
    id,
    name: OPTIONS[id].name,
    price_type: "flat",
    provider_id: "manual_manual",
    shipping_profile_id: OPTIONS[id].profile,
    service_zone: {
      fulfillment_set_id: "fuset_1",
      fulfillment_set: { type: "shipping", location: { id: "sloc_1" } },
    },
  })

  const graph = jest.fn(async ({ entity, filters, fields }: any) => {
    switch (entity) {
      case "cart":
        return { data: [projected(storedCart(), fields)] }
      case "sales_channels":
        return {
          data: [
            {
              id: "sc_1",
              stock_locations: [
                {
                  id: "sloc_1",
                  name: "Warehouse",
                  fulfillment_sets: [
                    {
                      id: "fuset_1",
                      type: "shipping",
                      service_zones: [
                        {
                          shipping_options: Object.keys(OPTIONS).map((id) => ({
                            shipping_profile_id: OPTIONS[id].profile,
                            rules: [],
                          })),
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        }
      case "shipping_options":
      case "shipping_option": {
        const profiles: string[] | undefined = filters?.shipping_profile_id
        return {
          data: Object.keys(OPTIONS)
            .filter((id) => !profiles || profiles.includes(OPTIONS[id].profile))
            .map(optionRow),
        }
      }
      default:
        return { data: [] }
    }
  })

  const remoteQuery = jest.fn(async (queryObj: any) => {
    const profiles: string[] | undefined =
      queryObj?.variables?.filters?.shipping_profile_id ?? queryObj?.variables?.shipping_profile_id
    return Object.keys(OPTIONS)
      .filter((id) => !profiles || profiles.includes(OPTIONS[id].profile))
      .map((id) => ({
        ...optionRow(id),
        calculated_price: { calculated_amount: OPTIONS[id].amount, is_calculated_price_tax_inclusive: false },
      }))
  })

  const cartService = {
    updateShippingMethods: jest.fn(async (rows: any[]) => {
      updates.push(...rows)
      for (const row of rows) {
        const method = stored.methods.find((m) => m.id === row.id)
        if (method) {
          method.amount = row.amount
        }
      }
      return rows
    }),
    softDeleteShippingMethods: jest.fn(async (ids: string[]) => {
      deletes.push(...ids)
      stored.methods = stored.methods.filter((m) => !ids.includes(m.id))
    }),
    restoreShippingMethods: jest.fn(async () => void 0),
    listShippingMethods: jest.fn(async ({ id }: { id?: string[] } = {}) =>
      stored.methods.filter((m) => !id || id.includes(m.id)).map((m) => ({ ...m }))
    ),
  }

  const container = createContainer() as unknown as MedusaContainer
  container.register({
    [ContainerRegistrationKeys.QUERY]: asValue({ graph }),
    [ContainerRegistrationKeys.REMOTE_QUERY]: asValue(remoteQuery),
    [ContainerRegistrationKeys.LOGGER]: asValue({ warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }),
    [Modules.CART]: asValue(cartService),
    [Modules.LOCKING]: asValue({ acquire: jest.fn(async () => void 0), release: jest.fn(async () => void 0) }),
    [Modules.FULFILLMENT]: asValue({ calculateShippingOptionsPrices: jest.fn(async () => []) }),
  })

  return { container, updates, deletes, graph, cartService }
}

const lamp: Item = { id: "li_lamp", requires_shipping: true, profile: "sp_default" }
const sofa: Item = { id: "li_sofa", requires_shipping: true, profile: "sp_furniture" }
const standard: Method = { id: "sm_standard", shipping_option_id: "so_standard", amount: 500, data: {} }
const freight: Method = { id: "sm_freight", shipping_option_id: "so_freight", amount: 1500, data: {} }

const refresh = (container: MedusaContainer) =>
  refreshCartShippingMethodsWorkflow(container).run({ input: { cart_id: "cart_1" } })

describe("refreshCartShippingMethodsWorkflow reading the cart itself", () => {
  it("reads only the fields it judges the methods by, and no totals", async () => {
    const { container, graph } = harness({ items: [lamp], methods: [standard] })

    await refresh(container)

    const reads = graph.mock.calls
      .map(([args]) => args)
      .filter((args) => args?.entity === "cart" && args?.filters?.id === "cart_1")
    // Its own read, then the pricing workflow's.
    expect(reads[0].fields).toEqual(refreshCartShippingMethodsCartFields)
    // What the validate hook is given (id, total, currency, region, sales
    // channel, address), and no relation read whole.
    expect(refreshCartShippingMethodsCartFields).toEqual(
      expect.arrayContaining(["id", "total", "currency_code", "region_id", "sales_channel_id", "shipping_address.*"])
    )
    expect(refreshCartShippingMethodsCartFields).not.toContain("items.*")
    expect(refreshCartShippingMethodsCartFields).not.toContain("shipping_methods.*")
  })

  it("keeps each method an item of the cart still ships with, in a cart of two profiles", async () => {
    const { container, updates, deletes } = harness({ items: [lamp, sofa], methods: [standard, freight] })

    const { result } = await refresh(container)

    expect(deletes).toEqual([])
    expect(updates.map((row) => row.id).sort()).toEqual(["sm_freight", "sm_standard"])
    expect(result.changed).toBe(false)
  })

  it("drops a method whose profile no item of the cart ships with", async () => {
    const { container, updates, deletes } = harness({ items: [lamp], methods: [standard, freight] })

    const { result } = await refresh(container)

    expect(deletes).toEqual(["sm_freight"])
    expect(updates.map((row) => row.id)).toEqual(["sm_standard"])
    expect(result.changed).toBe(true)
  })

  it("says a method changed by its stored amount", async () => {
    const { container, updates } = harness({ items: [lamp], methods: [{ ...standard, amount: 0 }] })

    const { result } = await refresh(container)

    expect(updates).toEqual([expect.objectContaining({ id: "sm_standard", amount: 500, name: "Standard" })])
    expect(result.changed).toBe(true)
  })

  it("says nothing changed when the stored amount is the price", async () => {
    const { container } = harness({ items: [lamp], methods: [standard] })

    const { result } = await refresh(container)

    expect(result.changed).toBe(false)
  })
})

/**
 * A caller that read the cart after its items changed (an add, a removal, a
 * line update) hands it in with its items' profiles, which nothing after that
 * read rewrites. Tax lines and promotions written since may have moved the
 * methods' amounts, so with `refetch_shipping_methods` the refresh reads the
 * methods again, alone, and judges by them.
 */
describe("refreshCartShippingMethodsWorkflow with the cart handed in", () => {
  /** The cart as refreshCartItemsWorkflow read it (cartFieldsForRefreshSteps), at that moment. */
  const handedIn = (items: Item[], methods: Method[]) => ({
    id: "cart_1",
    completed_at: null,
    currency_code: "uyu",
    region_id: "reg_1",
    sales_channel_id: "sc_1",
    total: 9000,
    shipping_address: { country_code: "uy" },
    items: items.map(asCartItem),
    shipping_methods: methods.map((method) => ({ ...method })),
  })

  const freshMethodReads = (cartService: { listShippingMethods: jest.Mock }) =>
    cartService.listShippingMethods.mock.calls.filter(([filters]) => filters?.cart_id === "cart_1")

  const ownCartReads = (graph: jest.Mock) =>
    graph.mock.calls.filter(
      ([args]) => args?.entity === "cart" && JSON.stringify(args?.fields) === JSON.stringify(refreshCartShippingMethodsCartFields)
    )

  it("reads the methods again, alone, and not the cart", async () => {
    const { container, graph, cartService } = harness({ items: [lamp], methods: [standard] })

    await refreshCartShippingMethodsWorkflow(container).run({
      input: { cart: handedIn([lamp], [standard]), refetch_shipping_methods: true },
    })

    expect(ownCartReads(graph)).toHaveLength(0)
    expect(freshMethodReads(cartService)).toHaveLength(1)
  })

  it("judges a method changed by its amount as stored, not as handed in", async () => {
    // Handed in at 500; a write since the caller's read made it 0.
    const { container, updates } = harness({ items: [lamp], methods: [{ ...standard, amount: 0 }] })

    const { result } = await refreshCartShippingMethodsWorkflow(container).run({
      input: { cart: handedIn([lamp], [standard]), refetch_shipping_methods: true },
    })

    expect(updates).toEqual([expect.objectContaining({ id: "sm_standard", amount: 500 })])
    expect(result.changed).toBe(true)
  })

  it("drops the method of a profile that left the cart with a removed item, and keeps the other", async () => {
    // The sofa was removed: the cart as read after the removal holds the lamp alone.
    const { container, updates, deletes } = harness({ items: [lamp], methods: [standard, freight] })

    const { result } = await refreshCartShippingMethodsWorkflow(container).run({
      input: { cart: handedIn([lamp], [standard, freight]), refetch_shipping_methods: true },
    })

    expect(deletes).toEqual(["sm_freight"])
    expect(updates.map((row) => row.id)).toEqual(["sm_standard"])
    expect(result.changed).toBe(true)
    expect(result.shipping_methods).toEqual([expect.objectContaining({ id: "sm_standard", amount: 500 })])
  })

  it("does not read the methods again when the caller has written nothing since its read", async () => {
    const { container, graph, cartService } = harness({ items: [lamp], methods: [standard] })

    await refreshCartShippingMethodsWorkflow(container).run({
      input: { cart: handedIn([lamp], [standard]) },
    })

    expect(ownCartReads(graph)).toHaveLength(0)
    expect(freshMethodReads(cartService)).toHaveLength(0)
  })
})

describe("the cart the validate hook is given", () => {
  beforeEach(() => {
    hookCarts.length = 0
  })

  const shapeOf = (cart: Record<string, unknown>) => HOOK_SHAPE.filter((key) => key in cart)

  it("has the same fields when the refresh reads the cart, is handed it, or reads only the methods again", async () => {
    const handed = {
      id: "cart_1",
      completed_at: null,
      currency_code: "uyu",
      region_id: "reg_1",
      sales_channel_id: "sc_1",
      total: 9000,
      shipping_address: { country_code: "uy" },
      items: [lamp].map(asCartItem),
      shipping_methods: [{ ...standard }],
    }

    await refreshCartShippingMethodsWorkflow(harness({ items: [lamp], methods: [standard] }).container).run({
      input: { cart_id: "cart_1" },
    })
    await refreshCartShippingMethodsWorkflow(harness({ items: [lamp], methods: [standard] }).container).run({
      input: { cart: handed },
    })
    await refreshCartShippingMethodsWorkflow(harness({ items: [lamp], methods: [standard] }).container).run({
      input: { cart: handed, refetch_shipping_methods: true },
    })

    expect(hookCarts).toHaveLength(3)
    for (const cart of hookCarts) {
      expect(shapeOf(cart)).toEqual(HOOK_SHAPE)
    }
  })
})

/**
 * Add and delete hold the cart's lock while they write the items and refresh,
 * so their refreshes don't interleave. A writer that doesn't take it could
 * remove an item between an add's read and its refresh. The add's refresh
 * still prices the options from the cart as stored
 * (listShippingOptionsForCartWithPricingWorkflow reads it), so the removed
 * item's option is no longer offered and its method goes then; the removal's
 * own refresh finds nothing left to drop.
 */
describe("an item removed between an add's read and its refresh", () => {
  it("leaves the cart with the method of the items it holds, whichever refresh runs first", async () => {
    // The add read the cart with the lamp and the sofa, each with its method.
    const stored = { items: [lamp, sofa], methods: [standard, freight] }
    const { container, deletes } = harness(stored)
    const handedToTheAdd = {
      id: "cart_1",
      completed_at: null,
      items: [lamp, sofa].map(asCartItem),
      shipping_methods: [standard, freight].map((method) => ({ ...method })),
    }

    // B removes the sofa before A's refresh.
    stored.items = [lamp]

    // A's refresh, with the items it read, prices from the cart as stored:
    // the freight is no longer offered, so it goes.
    const first = await refreshCartShippingMethodsWorkflow(container).run({
      input: { cart: handedToTheAdd, refetch_shipping_methods: true },
    })
    expect(deletes).toEqual(["sm_freight"])
    expect(first.result.changed).toBe(true)

    // B's refresh, with the cart as it read it after the removal, has nothing left to drop.
    const second = await refreshCartShippingMethodsWorkflow(container).run({
      input: {
        cart: {
          id: "cart_1",
          completed_at: null,
          items: [lamp].map(asCartItem),
          shipping_methods: [standard, freight].map((method) => ({ ...method })),
        },
        refetch_shipping_methods: true,
      },
    })

    expect(deletes).toEqual(["sm_freight"])
    expect(second.result.changed).toBe(false)
    expect(stored.methods.map((method) => [method.id, method.amount])).toEqual([["sm_standard", 500]])
  })
})
