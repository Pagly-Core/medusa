import { MedusaContainer } from "@medusajs/framework"
import { asValue, createContainer } from "@medusajs/framework/awilix"
import {
  CartWorkflowEvents,
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
  PriceListType,
} from "@medusajs/framework/utils"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import {
  updateLineItemsInCartWorkflow,
  updateLineItemsInCartWorkflowId,
} from ".."

type VariantSpec = {
  id: string
  priceSetId: string
  manageInventory?: boolean
  allowBackorder?: boolean
  inventoryItemId?: string
  requiredQuantity?: number
  stockedQuantity?: number
  reservedQuantity?: number
}

function buildBatchUpdateHarness(opts: {
  items: any[]
  variants: VariantSpec[]
  priceResolver: (
    priceSetId: string,
    context: Record<string, any>
  ) => {
    calculated_amount?: number | null
    original_amount?: number
    is_calculated_price_tax_inclusive?: boolean
    calculated_price?: { price_list_type?: string }
  }
}) {
  const captured = {
    lockAcquires: [] as string[],
    lockReleases: [] as string[],
    updatedBatches: [] as any[],
    deletedBatches: [] as string[][],
    emittedEvents: [] as any[],
    confirmInventoryCalls: [] as any[],
    pricingCalls: [] as { priceSetIds: string[]; context: any }[],
    cartRefreshQueries: 0,
  }

  const cartItems = opts.items.map((item) => ({ ...item }))

  const variantsData = opts.variants.map((v) => ({
    id: v.id,
    manage_inventory: v.manageInventory ?? false,
    allow_backorder: v.allowBackorder ?? false,
    price_set: { id: v.priceSetId },
    inventory_items: v.inventoryItemId
      ? [
          {
            variant_id: v.id,
            inventory_item_id: v.inventoryItemId,
            required_quantity: v.requiredQuantity ?? 1,
            inventory: {
              id: v.inventoryItemId,
              requires_shipping: true,
              location_levels: [
                {
                  id: `il_${v.inventoryItemId}`,
                  location_id: "sloc_1",
                  stocked_quantity: v.stockedQuantity ?? 10,
                  reserved_quantity: v.reservedQuantity ?? 0,
                  raw_stocked_quantity: v.stockedQuantity ?? 10,
                  raw_reserved_quantity: v.reservedQuantity ?? 0,
                  stock_locations: [
                    {
                      id: "sloc_1",
                      name: "Warehouse",
                      sales_channels: [{ id: "sc_1", name: "Web" }],
                    },
                  ],
                },
              ],
            },
          },
        ]
      : [],
  }))

  const stockByItem = new Map<string, number>()
  for (const v of opts.variants) {
    if (v.inventoryItemId) {
      stockByItem.set(
        v.inventoryItemId,
        (v.stockedQuantity ?? 10) - (v.reservedQuantity ?? 0)
      )
    }
  }

  const graph = jest.fn(async ({ entity, filters, fields }) => {
    switch (entity) {
      case "cart":
        if (fields?.includes("shipping_methods.*")) {
          captured.cartRefreshQueries += 1
        }
        return {
          data: [
            {
              id: "cart_1",
              currency_code: "uyu",
              region_id: "reg_1",
              sales_channel_id: "sc_1",
              customer_id: "cus_1",
              completed_at: null,
              region: { id: "reg_1", automatic_taxes: false },
              customer: { id: "cus_1" },
              items: cartItems.map((i) => ({
                ...i,
                adjustments: [],
                tax_lines: [],
              })),
              shipping_methods: [],
              promotions: [],
              payment_collection: null,
            },
          ],
        }
      case "variants":
      case "variant": {
        const ids = [filters?.id].flat().filter(Boolean)
        return {
          data: variantsData.filter((v) => !ids.length || ids.includes(v.id)),
        }
      }
      case "promotion":
        return { data: [] }
      default:
        return { data: [] }
    }
  })

  const pricingService = {
    calculatePrices: jest.fn(async ({ id }: { id: string[] }, { context }) => {
      captured.pricingCalls.push({ priceSetIds: id, context })
      return id.map((priceSetId) => ({
        id: priceSetId,
        ...opts.priceResolver(priceSetId, context),
      }))
    }),
  }

  const inventoryService = {
    confirmInventory: jest.fn(
      async (inventoryItemId: string, _locs: any, qty: any) => {
        const numericQty = Number(qty)
        captured.confirmInventoryCalls.push({
          inventoryItemId,
          qty: numericQty,
        })
        const available = stockByItem.get(inventoryItemId) ?? 0
        return available >= numericQty
      }
    ),
  }

  const cartService = {
    listLineItems: jest.fn(async ({ id }: { id: string[] }) =>
      cartItems.filter((i) => id.includes(i.id)).map((i) => ({ ...i }))
    ),
    updateLineItems: jest.fn(async (updates: any[]) => {
      captured.updatedBatches.push(updates)
      for (const entry of updates) {
        const idx = cartItems.findIndex((i) => i.id === entry.selector.id)
        if (idx !== -1) {
          cartItems[idx] = { ...cartItems[idx], ...entry.data }
        }
      }
      return updates
    }),
    softDeleteLineItems: jest.fn(async (ids: string[]) => {
      captured.deletedBatches.push(ids)
      for (const id of ids) {
        const idx = cartItems.findIndex((i) => i.id === id)
        if (idx !== -1) {
          cartItems.splice(idx, 1)
        }
      }
    }),
    restoreLineItems: jest.fn(async () => void 0),
  }

  const lockingService = {
    acquire: jest.fn(async (keys: string | string[]) => {
      captured.lockAcquires.push(...[keys].flat())
    }),
    release: jest.fn(async (keys: string | string[]) => {
      captured.lockReleases.push(...[keys].flat())
    }),
  }

  const eventBus = {
    emit: jest.fn(async (events: any) => {
      captured.emittedEvents.push(...[events].flat())
    }),
    releaseGroupedEvents: jest.fn(async () => void 0),
    clearGroupedEvents: jest.fn(async () => void 0),
  }

  const container = createContainer() as unknown as MedusaContainer
  container.register({
    [ContainerRegistrationKeys.QUERY]: asValue({ graph }),
    [Modules.PRICING]: asValue(pricingService),
    [Modules.INVENTORY]: asValue(inventoryService),
    [Modules.CART]: asValue(cartService),
    [Modules.LOCKING]: asValue(lockingService),
    [Modules.EVENT_BUS]: asValue(eventBus),
  })

  return { container, cartItems, captured }
}

describe("updateLineItemsInCartWorkflow", () => {
  let unitPriceAdditionsHandler: ((input: any) => Promise<any>) | undefined

  beforeAll(() => {
    updateLineItemsInCartWorkflow.hooks.setUnitPriceAdditions(async (input) => {
      if (unitPriceAdditionsHandler) {
        return await unitPriceAdditionsHandler(input)
      }
      return new StepResponse([])
    })
  })

  afterEach(() => {
    unitPriceAdditionsHandler = undefined
  })

  it("exports updateLineItemsInCartWorkflowId from @medusajs/core-flows", () => {
    expect(updateLineItemsInCartWorkflowId).toBe("update-line-items-in-cart")
  })

  it("updates K bundle lines under one lock, one refresh, per-line quantities, and per-line unitPriceAdditions", async () => {
    const sharedSalePriceSet = {
      calculated_amount: 800,
      original_amount: 1000,
      is_calculated_price_tax_inclusive: true,
      calculated_price: { price_list_type: PriceListType.SALE },
    }

    const harness = buildBatchUpdateHarness({
      items: [
        {
          id: "li_1",
          title: "Mug",
          variant_id: "var_mug",
          quantity: 1,
          unit_price: 1000,
          is_custom_price: false,
          is_tax_inclusive: false,
          metadata: { bundle_key: "b1", personalization: { monogram: "AB" } },
        },
        {
          id: "li_2",
          title: "Saucer (sale, no addon)",
          variant_id: "var_saucer",
          quantity: 1,
          unit_price: 800,
          is_custom_price: false,
          is_tax_inclusive: true,
          metadata: { bundle_key: "b1" },
        },
        {
          id: "li_3",
          title: "Saucer (sale, with addon)",
          variant_id: "var_saucer",
          quantity: 1,
          unit_price: 800,
          is_custom_price: false,
          is_tax_inclusive: true,
          metadata: { bundle_key: "b1", personalization: { wrap: true } },
        },
        {
          id: "li_4",
          title: "Custom gift note",
          variant_id: "var_mug",
          quantity: 1,
          unit_price: 500,
          is_custom_price: true,
          is_tax_inclusive: false,
          metadata: { bundle_key: "b1" },
        },
      ],
      variants: [
        { id: "var_mug", priceSetId: "ps_mug" },
        { id: "var_saucer", priceSetId: "ps_saucer" },
      ],
      priceResolver: (priceSetId, context) => {
        if (priceSetId === "ps_mug") {
          // Tier pricing: cheaper when quantity >= 4
          return {
            calculated_amount: context.quantity >= 4 ? 900 : 1000,
            is_calculated_price_tax_inclusive: false,
          }
        }
        return sharedSalePriceSet
      },
    })

    const receivedHookItems: any[] = []
    unitPriceAdditionsHandler = async ({ items }) => {
      receivedHookItems.push(...items)
      // Return per-line additions: +250 for li_1, 0 for li_2, +150 for li_3, +999 (ignored) for custom li_4
      return new StepResponse([250, 0, 150, 999])
    }

    await updateLineItemsInCartWorkflow(harness.container).run({
      input: {
        cart_id: "cart_1",
        items: [
          {
            item_id: "li_1",
            update: { quantity: 4, metadata: { updated: true } },
          },
          { item_id: "li_2", update: { quantity: 2 } },
          { item_id: "li_3", update: { quantity: 2 } },
          { item_id: "li_4", update: { quantity: 2 } },
        ],
      },
    })

    // Single outer lock + single nested refreshCartItemsWorkflow lock (not K locks).
    // Verify refreshCartItemsWorkflow ran ONCE and CartWorkflowEvents.UPDATED emitted ONCE.
    expect(harness.captured.cartRefreshQueries).toBe(1)
    expect(harness.captured.emittedEvents).toEqual([
      expect.objectContaining({
        name: CartWorkflowEvents.UPDATED,
        data: { id: "cart_1" },
      }),
    ])
    expect(harness.captured.lockAcquires.length).toBe(
      harness.captured.lockReleases.length
    )

    // Hook received all 4 updated lines with merged metadata and updated quantities.
    expect(receivedHookItems.map((i) => i.id)).toEqual([
      "li_1",
      "li_2",
      "li_3",
      "li_4",
    ])
    expect(receivedHookItems[0].quantity).toBe(4)
    expect(receivedHookItems[0].metadata).toEqual({
      bundle_key: "b1",
      personalization: { monogram: "AB" },
      updated: true,
    })

    // Single batch update call with exact per-line prices & compare_at_unit_price.
    expect(harness.captured.updatedBatches).toHaveLength(1)
    const [u1, u2, u3, u4] = harness.captured.updatedBatches[0]

    // li_1: tier price 900 (qty 4) + addition 250 = 1150
    expect(u1.selector).toEqual({ id: "li_1" })
    expect(u1.data.quantity).toBe(4)
    expect(Number(u1.data.unit_price)).toBe(1150)
    expect(u1.data.compare_at_unit_price).toBeNull()
    expect(u1.data.is_custom_price).toBe(false)
    expect(u1.data.is_tax_inclusive).toBe(false)

    // li_2: sale 800 / original 1000, addition 0 (shared price set unmutated!)
    expect(u2.selector).toEqual({ id: "li_2" })
    expect(u2.data.quantity).toBe(2)
    expect(Number(u2.data.unit_price)).toBe(800)
    expect(Number(u2.data.compare_at_unit_price)).toBe(1000)
    expect(u2.data.is_tax_inclusive).toBe(true)

    // li_3: sale 800+150=950 / original 1000+150=1150
    expect(u3.selector).toEqual({ id: "li_3" })
    expect(u3.data.quantity).toBe(2)
    expect(Number(u3.data.unit_price)).toBe(950)
    expect(Number(u3.data.compare_at_unit_price)).toBe(1150)
    expect(u3.data.is_tax_inclusive).toBe(true)

    // li_4: custom-priced item keeps unit_price 500 and ignores addition 999
    expect(u4.selector).toEqual({ id: "li_4" })
    expect(u4.data.quantity).toBe(2)
    expect(Number(u4.data.unit_price)).toBe(500)
    expect(u4.data.is_custom_price).toBe(true)
    expect(sharedSalePriceSet.calculated_amount).toBe(800)
    expect(sharedSalePriceSet.original_amount).toBe(1000)
  })

  it("confirms combined inventory across all K lines and rejects before mutating any line when out of stock", async () => {
    const harness = buildBatchUpdateHarness({
      items: [
        {
          id: "li_1",
          title: "Bundle A",
          variant_id: "var_shared",
          quantity: 1,
          unit_price: 1000,
          is_custom_price: false,
          is_tax_inclusive: false,
        },
        {
          id: "li_2",
          title: "Bundle B",
          variant_id: "var_shared",
          quantity: 1,
          unit_price: 1000,
          is_custom_price: false,
          is_tax_inclusive: false,
        },
        {
          id: "li_remove",
          title: "Removed Line",
          variant_id: "var_other",
          quantity: 1,
          unit_price: 500,
          is_custom_price: false,
          is_tax_inclusive: false,
        },
      ],
      variants: [
        {
          id: "var_shared",
          priceSetId: "ps_shared",
          manageInventory: true,
          inventoryItemId: "iitem_shared",
          stockedQuantity: 5,
          reservedQuantity: 0,
        },
      ],
      priceResolver: () => ({ calculated_amount: 1000 }),
    })

    // Each line asks for 3 of the same variant (combined 6 > 5 stocked).
    await expect(
      updateLineItemsInCartWorkflow(harness.container).run({
        input: {
          cart_id: "cart_1",
          items: [
            { item_id: "li_1", update: { quantity: 3 } },
            { item_id: "li_2", update: { quantity: 3 } },
            { item_id: "li_remove", update: { quantity: 0 } },
          ],
        },
      })
    ).rejects.toMatchObject({
      type: MedusaError.Types.NOT_ALLOWED,
      code: MedusaError.Codes.INSUFFICIENT_INVENTORY,
      message: expect.stringMatching(/inventory/i),
    })

    // Zero mutations happened (neither update nor delete!) and lock was released.
    expect(harness.captured.updatedBatches).toHaveLength(0)
    expect(harness.captured.deletedBatches).toHaveLength(0)
    expect(harness.captured.cartRefreshQueries).toBe(0)
    expect(harness.captured.lockAcquires).toEqual(["cart_1"])
    expect(harness.captured.lockReleases).toEqual(["cart_1"])
  })

  it("includes untouched same-variant cart lines in combined inventory check, rejecting over-stock and allowing within-stock", async () => {
    const makeHarness = (untouchedQty: number) =>
      buildBatchUpdateHarness({
        items: [
          {
            id: "li_untouched",
            title: "Standalone same variant",
            variant_id: "var_shared",
            quantity: untouchedQty,
            unit_price: 1000,
            is_custom_price: false,
            is_tax_inclusive: false,
          },
          {
            id: "li_bundle",
            title: "Bundle line same variant",
            variant_id: "var_shared",
            quantity: 1,
            unit_price: 1000,
            is_custom_price: false,
            is_tax_inclusive: false,
          },
          {
            id: "li_removed_same",
            title: "Removed same variant",
            variant_id: "var_shared",
            quantity: 2,
            unit_price: 1000,
            is_custom_price: false,
            is_tax_inclusive: false,
          },
        ],
        variants: [
          {
            id: "var_shared",
            priceSetId: "ps_shared",
            manageInventory: true,
            inventoryItemId: "iitem_shared",
            stockedQuantity: 5,
            reservedQuantity: 0,
          },
        ],
        priceResolver: () => ({ calculated_amount: 1000 }),
      })

    // untouched(3) + updated(3) = 6 > 5 stocked (removed line excluded) -> rejected!
    const hOver = makeHarness(3)
    await expect(
      updateLineItemsInCartWorkflow(hOver.container).run({
        input: {
          cart_id: "cart_1",
          items: [
            { item_id: "li_bundle", update: { quantity: 3 } },
            { item_id: "li_removed_same", update: { quantity: 0 } },
          ],
        },
      })
    ).rejects.toMatchObject({
      type: MedusaError.Types.NOT_ALLOWED,
      code: MedusaError.Codes.INSUFFICIENT_INVENTORY,
    })
    expect(hOver.captured.updatedBatches).toHaveLength(0)
    expect(hOver.captured.deletedBatches).toHaveLength(0)
    expect(hOver.captured.cartRefreshQueries).toBe(0)
    expect(hOver.captured.lockAcquires).toEqual(["cart_1"])
    expect(hOver.captured.lockReleases).toEqual(["cart_1"])

    // untouched(2) + updated(3) = 5 <= 5 stocked (removed line excluded!) -> succeeds!
    const hOk = makeHarness(2)
    await updateLineItemsInCartWorkflow(hOk.container).run({
      input: {
        cart_id: "cart_1",
        items: [
          { item_id: "li_bundle", update: { quantity: 3 } },
          { item_id: "li_removed_same", update: { quantity: 0 } },
        ],
      },
    })
    expect(hOk.captured.confirmInventoryCalls).toEqual([
      { inventoryItemId: "iitem_shared", qty: 5 },
    ])
    expect(hOk.captured.deletedBatches).toEqual([["li_removed_same"]])
    expect(hOk.captured.updatedBatches).toHaveLength(1)
    expect(hOk.captured.cartRefreshQueries).toBe(1)
  })

  it("preserves explicit unit_price and compare_at_unit_price overrides and rejects missing variant price", async () => {
    const hOverride = buildBatchUpdateHarness({
      items: [
        {
          id: "li_1",
          title: "Item 1",
          variant_id: "var_1",
          quantity: 1,
          unit_price: 1000,
          is_custom_price: false,
          is_tax_inclusive: false,
        },
        {
          id: "li_2",
          title: "Item 2",
          variant_id: "var_1",
          quantity: 1,
          unit_price: 1000,
          is_custom_price: false,
          is_tax_inclusive: false,
        },
      ],
      variants: [{ id: "var_1", priceSetId: "ps_1" }],
      priceResolver: () => ({
        calculated_amount: 800,
        original_amount: 1000,
        calculated_price: { price_list_type: PriceListType.SALE },
      }),
    })

    unitPriceAdditionsHandler = async () => new StepResponse([500, 100])

    await updateLineItemsInCartWorkflow(hOverride.container).run({
      input: {
        cart_id: "cart_1",
        items: [
          {
            item_id: "li_1",
            update: {
              quantity: 2,
              unit_price: 777,
              compare_at_unit_price: 999,
            },
          },
          {
            item_id: "li_2",
            update: { quantity: 2, compare_at_unit_price: 1200 },
          },
        ],
      },
    })

    const [u1, u2] = hOverride.captured.updatedBatches[0]
    // Explicit unit_price sets is_custom_price=true, keeps explicit values, ignores addition 500
    expect(Number(u1.data.unit_price)).toBe(777)
    expect(Number(u1.data.compare_at_unit_price)).toBe(999)
    expect(u1.data.is_custom_price).toBe(true)
    // Explicit compare_at_unit_price on non-custom line preserved while unit_price gets addition 100
    expect(Number(u2.data.unit_price)).toBe(900)
    expect(Number(u2.data.compare_at_unit_price)).toBe(1200)

    // Missing variant price (calculated_amount: null) throws INVALID_DATA before mutating
    const hMissingPrice = buildBatchUpdateHarness({
      items: [
        {
          id: "li_1",
          title: "Item 1",
          variant_id: "var_1",
          quantity: 1,
          unit_price: 1000,
          is_custom_price: false,
          is_tax_inclusive: false,
        },
      ],
      variants: [{ id: "var_1", priceSetId: "ps_1" }],
      priceResolver: () => ({ calculated_amount: null }),
    })

    await expect(
      updateLineItemsInCartWorkflow(hMissingPrice.container).run({
        input: {
          cart_id: "cart_1",
          items: [{ item_id: "li_1", update: { quantity: 2 } }],
        },
      })
    ).rejects.toMatchObject({
      type: MedusaError.Types.INVALID_DATA,
      message: expect.stringMatching(/does not have a price/i),
    })
    expect(hMissingPrice.captured.updatedBatches).toHaveLength(0)
    expect(hMissingPrice.captured.cartRefreshQueries).toBe(0)
    expect(hMissingPrice.captured.lockAcquires).toEqual(["cart_1"])
    expect(hMissingPrice.captured.lockReleases).toEqual(["cart_1"])
  })

  it("handles mixed updates and zero-quantity removals in one locked batch and skips pricing removed lines", async () => {
    const harness = buildBatchUpdateHarness({
      items: [
        {
          id: "li_remove",
          title: "Item 1",
          variant_id: "var_1",
          quantity: 2,
          unit_price: 1000,
          is_custom_price: false,
          is_tax_inclusive: false,
        },
        {
          id: "li_keep",
          title: "Item 2",
          variant_id: "var_2",
          quantity: 1,
          unit_price: 2000,
          is_custom_price: false,
          is_tax_inclusive: false,
        },
      ],
      variants: [
        {
          id: "var_2",
          priceSetId: "ps_2",
          manageInventory: true,
          inventoryItemId: "iitem_2",
          stockedQuantity: 10,
        },
      ],
      priceResolver: () => ({ calculated_amount: 2000 }),
    })

    const hookItemIds: string[] = []
    unitPriceAdditionsHandler = async ({ items }) => {
      hookItemIds.push(...items.map((i: any) => i.id!))
      return new StepResponse([100])
    }

    await updateLineItemsInCartWorkflow(harness.container).run({
      input: {
        cart_id: "cart_1",
        items: [
          { item_id: "li_remove", update: { quantity: 0 } },
          { item_id: "li_keep", update: { quantity: 3 } },
        ],
      },
    })

    expect(hookItemIds).toEqual(["li_keep"])
    expect(harness.captured.deletedBatches).toEqual([["li_remove"]])
    expect(harness.captured.updatedBatches).toHaveLength(1)
    expect(harness.captured.updatedBatches[0][0].selector).toEqual({
      id: "li_keep",
    })
    expect(harness.captured.updatedBatches[0][0].data.quantity).toBe(3)
    expect(Number(harness.captured.updatedBatches[0][0].data.unit_price)).toBe(
      2100
    )
    expect(harness.captured.cartRefreshQueries).toBe(1)
    expect(harness.captured.emittedEvents).toHaveLength(1)
  })

  it("handles empty items array as a no-op without refreshing or emitting", async () => {
    const harness = buildBatchUpdateHarness({
      items: [],
      variants: [],
      priceResolver: () => ({ calculated_amount: 1000 }),
    })

    await updateLineItemsInCartWorkflow(harness.container).run({
      input: {
        cart_id: "cart_1",
        items: [],
      },
    })

    expect(harness.captured.updatedBatches).toHaveLength(0)
    expect(harness.captured.deletedBatches).toHaveLength(0)
    expect(harness.captured.cartRefreshQueries).toBe(0)
    expect(harness.captured.emittedEvents).toHaveLength(0)
    expect(harness.captured.lockAcquires).toEqual(["cart_1"])
    expect(harness.captured.lockReleases).toEqual(["cart_1"])
  })

  it("rejects missing item_id, duplicate item_id, and negative quantity before mutating", async () => {
    const baseItems = [
      {
        id: "li_1",
        title: "Item 1",
        variant_id: "var_1",
        quantity: 1,
        unit_price: 1000,
        is_custom_price: false,
        is_tax_inclusive: false,
      },
    ]

    const hMissing = buildBatchUpdateHarness({
      items: baseItems,
      variants: [{ id: "var_1", priceSetId: "ps_1" }],
      priceResolver: () => ({ calculated_amount: 1000 }),
    })
    await expect(
      updateLineItemsInCartWorkflow(hMissing.container).run({
        input: {
          cart_id: "cart_1",
          items: [{ item_id: "li_nope", update: { quantity: 2 } }],
        },
      })
    ).rejects.toMatchObject({
      type: MedusaError.Types.NOT_FOUND,
      message: expect.stringMatching(/not found/i),
    })
    expect(hMissing.captured.updatedBatches).toHaveLength(0)
    expect(hMissing.captured.deletedBatches).toHaveLength(0)
    expect(hMissing.captured.cartRefreshQueries).toBe(0)
    expect(hMissing.captured.lockAcquires).toEqual(["cart_1"])
    expect(hMissing.captured.lockReleases).toEqual(["cart_1"])

    const hDup = buildBatchUpdateHarness({
      items: baseItems,
      variants: [{ id: "var_1", priceSetId: "ps_1" }],
      priceResolver: () => ({ calculated_amount: 1000 }),
    })
    await expect(
      updateLineItemsInCartWorkflow(hDup.container).run({
        input: {
          cart_id: "cart_1",
          items: [
            { item_id: "li_1", update: { quantity: 2 } },
            { item_id: "li_1", update: { quantity: 3 } },
          ],
        },
      })
    ).rejects.toMatchObject({
      type: MedusaError.Types.INVALID_DATA,
      message: expect.stringMatching(/duplicate/i),
    })
    expect(hDup.captured.updatedBatches).toHaveLength(0)
    expect(hDup.captured.deletedBatches).toHaveLength(0)
    expect(hDup.captured.cartRefreshQueries).toBe(0)
    expect(hDup.captured.lockAcquires).toEqual(["cart_1"])
    expect(hDup.captured.lockReleases).toEqual(["cart_1"])

    const hNeg = buildBatchUpdateHarness({
      items: baseItems,
      variants: [{ id: "var_1", priceSetId: "ps_1" }],
      priceResolver: () => ({ calculated_amount: 1000 }),
    })
    await expect(
      updateLineItemsInCartWorkflow(hNeg.container).run({
        input: {
          cart_id: "cart_1",
          items: [{ item_id: "li_1", update: { quantity: -1 } }],
        },
      })
    ).rejects.toMatchObject({
      type: MedusaError.Types.INVALID_DATA,
      message: expect.stringMatching(/greater than or equal to 0/i),
    })
    expect(hNeg.captured.updatedBatches).toHaveLength(0)
    expect(hNeg.captured.deletedBatches).toHaveLength(0)
    expect(hNeg.captured.cartRefreshQueries).toBe(0)
    expect(hNeg.captured.lockAcquires).toEqual(["cart_1"])
    expect(hNeg.captured.lockReleases).toEqual(["cart_1"])
  })

  // Pagly: a kit takes from the same stock as its own part.
  describe("lines that share stock", () => {
    const line = (id: string, variant_id: string, quantity: number) => ({
      id,
      title: id,
      variant_id,
      quantity,
      unit_price: 1000,
      is_custom_price: false,
      is_tax_inclusive: false,
    })
    const ringStock = {
      manageInventory: true,
      inventoryItemId: "iitem_ring",
      stockedQuantity: 4,
    }

    const update = async (
      quantities: Record<string, number>,
      kitSettings: Partial<VariantSpec> = {}
    ) => {
      const harness = buildBatchUpdateHarness({
        items: [
          line("li_ring", "var_ring", 2),
          line("li_engraved", "var_ring", 1),
          line("li_kit", "var_kit", 1),
          line("li_other", "var_other", 5),
        ],
        variants: [
          { id: "var_ring", priceSetId: "ps", ...ringStock },
          {
            id: "var_kit",
            priceSetId: "ps",
            ...ringStock,
            requiredQuantity: 2,
            ...kitSettings,
          },
          // Over its own stock, which is none of the others' business.
          {
            id: "var_other",
            priceSetId: "ps",
            manageInventory: true,
            inventoryItemId: "iitem_other",
            stockedQuantity: 1,
          },
        ],
        priceResolver: () => ({ calculated_amount: 1000 }),
      })

      const { errors } = await updateLineItemsInCartWorkflow(
        harness.container
      ).run({
        input: {
          cart_id: "cart_1",
          items: Object.entries(quantities).map(([item_id, quantity]) => ({
            item_id,
            update: { quantity },
          })),
        },
        throwOnError: false,
      })

      return errors.length
        ? (errors[0].error as MedusaError).code
        : harness.cartItems.map(({ quantity }) => quantity)
    }

    const REFUSED = MedusaError.Codes.INSUFFICIENT_INVENTORY

    it("counts an untouched kit when its part goes up", async () => {
      // 3 + 1 + 1 x 2 = 6 of 4.
      expect(await update({ li_ring: 3 })).toEqual(REFUSED)
    })

    it("counts an untouched part when its kit goes up", async () => {
      // 2 + 1 + 2 x 2 = 7 of 4.
      expect(await update({ li_kit: 2 })).toEqual(REFUSED)
    })

    it("doesn't count what is removed or lowered with it", async () => {
      // 4 of 4, with neither the kit nor the engraved one.
      expect(await update({ li_ring: 4, li_engraved: 0, li_kit: 0 })).toEqual([
        4, 5,
      ])
      // 1 + 3 = 4 of 4.
      expect(await update({ li_ring: 1, li_engraved: 3, li_kit: 0 })).toEqual([
        1, 3, 5,
      ])
    })

    it("takes fewer of a cart that is already over", async () => {
      // 1 + 1 + 1 x 2 = 4 would fit; 2 + 1 + 2 = 5 is over, and so is 5 of 1.
      expect(await update({ li_other: 4 })).toEqual([2, 1, 1, 4])
      expect(await update({ li_ring: 1 })).toEqual([1, 1, 1, 5])
      expect(await update({ li_ring: 2, li_engraved: 1 })).toEqual([2, 1, 1, 5])
    })

    it("doesn't count a kit that allows a backorder", async () => {
      expect(await update({ li_ring: 3 }, { allowBackorder: true })).toEqual([
        3, 1, 1, 5,
      ])
      expect(await update({ li_kit: 9 }, { allowBackorder: true })).toEqual([
        2, 1, 9, 5,
      ])
    })
  })
})
