import { MedusaContainer } from "@medusajs/framework"
import { asValue, createContainer } from "@medusajs/framework/awilix"
import {
  ApplicationMethodTargetType,
  ComputedActions,
  ContainerRegistrationKeys,
  Modules,
  PromotionActions,
} from "@medusajs/framework/utils"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { refreshCartItemsWorkflow } from "../refresh-cart-items"
import { refreshCartShippingMethodsCartFields } from "../refresh-cart-shipping-methods"
import { repriceCartShippingAfterPromotionsWorkflow } from "../reprice-cart-shipping-after-promotions"

type ShippingMethodFixture = {
  id: string
  name: string
  shipping_option_id: string | null
  amount: number
  subtotal?: number
  is_tax_inclusive?: boolean
  data?: Record<string, unknown>
  adjustments?: { id: string; code: string; amount: number }[]
  tax_lines?: any[]
}

type PromotionFixture = {
  id: string
  code: string
  is_automatic?: boolean
  application_method: {
    target_type: ApplicationMethodTargetType
  }
}

type CartState = {
  id: string
  sales_channel_id: string
  region_id: string
  currency_code: string
  locale?: string
  email?: string
  completed_at: null
  region: { id: string; automatic_taxes: boolean }
  shipping_address: { country_code: string }
  items: any[]
  shipping_methods: ShippingMethodFixture[]
  promotions: { id: string; code: string }[]
  payment_collection: {
    id: string
    amount: number
    raw_amount: number
    currency_code: string
    payment_sessions: { id: string }[]
  } | null
  item_total: number
  total: number
  raw_total: number
}

function buildRefreshTestHarness(opts: {
  initialShippingMethods?: ShippingMethodFixture[]
  initialPromotions?: { id: string; code: string }[]
  activePromotions?: PromotionFixture[]
  automaticTaxes?: boolean
  paymentCollection?: CartState["payment_collection"]
  /** Threshold at or above which shipping is free (0), otherwise paidShippingAmount. */
  freeShippingThreshold?: number
  /** Paid shipping price when item_total < freeShippingThreshold. */
  paidShippingAmount?: number
  /** Whether the shipping option's calculated price is tax-inclusive. */
  shippingTaxInclusive?: boolean
  /** Item discount applied by computeActions when an item promo is present. */
  itemPromoDiscount?: number
  /** Whether the shipping option is valid in the store. */
  shippingOptionValid?: boolean
  /** Whether the tax module returns lines for items (a region with no tax rates returns none). */
  itemTaxLines?: boolean
}) {
  const {
    initialShippingMethods = [],
    initialPromotions = [],
    activePromotions = [],
    automaticTaxes = true,
    paymentCollection = null,
    freeShippingThreshold = 5000,
    paidShippingAmount = 1000,
    shippingTaxInclusive = false,
    itemPromoDiscount = 1500,
    shippingOptionValid = true,
    itemTaxLines = true,
  } = opts

  const trace: string[] = []
  const captured = {
    taxShippingCalls: [] as any[],
    taxItemCalls: [] as any[],
    shippingUpdates: [] as any[],
    shippingDeletes: [] as string[][],
    paymentUpdates: [] as any[],
    computeActionsCalls: [] as any[],
    promotionQueries: [] as any[],
    lockAcquires: [] as string[],
    lockReleases: [] as string[],
    beforePaymentTotals: [] as number[],
  }

  const cartState: CartState = {
    id: "cart_1",
    sales_channel_id: "sc_1",
    region_id: "reg_1",
    currency_code: "uyu",
    completed_at: null,
    region: { id: "reg_1", automatic_taxes: automaticTaxes },
    shipping_address: { country_code: "uy" },
    items: [
      {
        id: "li_1",
        title: "Lamp",
        product_id: "prod_1",
        variant_id: "var_1",
        quantity: 1,
        unit_price: 5500,
        total: 5500,
        requires_shipping: true,
        adjustments: [],
        tax_lines: [],
        variant: {
          id: "var_1",
          manage_inventory: false,
          allow_backorder: false,
          inventory_items: [],
          product: {
            id: "prod_1",
            shipping_profile: { id: "sp_default" },
          },
        },
      },
    ],
    shipping_methods: initialShippingMethods.map((m) => ({
      ...m,
      adjustments: m.adjustments ? [...m.adjustments] : [],
      tax_lines: m.tax_lines ? [...m.tax_lines] : [],
    })),
    promotions: [...initialPromotions],
    payment_collection: paymentCollection ? { ...paymentCollection } : null,
    item_total: 5500,
    total: 5500 + initialShippingMethods.reduce((sum, m) => sum + m.amount, 0),
    raw_total:
      5500 + initialShippingMethods.reduce((sum, m) => sum + m.amount, 0),
  }

  const computeShippingSubtotal = (sm: ShippingMethodFixture) => {
    const rateSum = (sm.tax_lines ?? []).reduce(
      (sum: number, tl: any) => sum + Number(tl.rate ?? 0),
      0
    )
    if (sm.is_tax_inclusive && rateSum > 0) {
      return Math.round(sm.amount / (1 + rateSum / 100))
    }
    return sm.amount
  }

  const recomputeCartTotals = () => {
    const itemDiscount = cartState.items.reduce(
      (sum, item) =>
        sum +
        (item.adjustments ?? []).reduce(
          (aSum: number, adj: any) => aSum + Number(adj.amount),
          0
        ),
      0
    )
    const itemTotal = 5500 - itemDiscount
    cartState.items[0].total = itemTotal
    cartState.item_total = itemTotal

    const shippingTotal = cartState.shipping_methods.reduce((sum, method) => {
      method.subtotal = computeShippingSubtotal(method)
      const adjTotal = (method.adjustments ?? []).reduce(
        (aSum, adj) => aSum + Number(adj.amount),
        0
      )
      return sum + Math.max(0, method.amount - adjTotal)
    }, 0)

    cartState.total = itemTotal + shippingTotal
    cartState.raw_total = cartState.total
  }

  recomputeCartTotals()

  const cloneCart = () => JSON.parse(JSON.stringify(cartState))

  const graph = jest.fn(async ({ entity, filters }) => {
    switch (entity) {
      case "cart":
        return { data: [cloneCart()] }
      case "promotion": {
        captured.promotionQueries.push(filters)
        const matched = activePromotions.filter((promo) => {
          if (filters?.$or) {
            return filters.$or.some((clause: any) => {
              if (clause.is_automatic && promo.is_automatic) {
                return true
              }
              if (clause.code) {
                const codes = [clause.code].flat()
                return codes.includes(promo.code)
              }
              return false
            })
          }
          if (filters?.is_automatic) {
            return !!promo.is_automatic
          }
          if (filters?.code) {
            const codes = [filters.code].flat()
            return codes.includes(promo.code)
          }
          return true
        })
        return { data: matched }
      }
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
                          shipping_options: [
                            { shipping_profile_id: "sp_default", rules: [] },
                          ],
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
      case "shipping_option":
        if (!shippingOptionValid) {
          return { data: [] }
        }
        return {
          data: [
            {
              id: "so_standard",
              name: "Standard Shipping",
              price_type: "flat",
              provider_id: "manual_manual",
              shipping_profile_id: "sp_default",
              service_zone: {
                fulfillment_set_id: "fuset_1",
                fulfillment_set: {
                  type: "shipping",
                  location: { id: "sloc_1" },
                },
              },
            },
          ],
        }
      case "variants":
      case "variant":
        return {
          data: [
            {
              id: "var_1",
              title: "Default",
              manage_inventory: false,
              allow_backorder: false,
              price_set: { id: "ps_1" },
              inventory_items: [],
              product: {
                id: "prod_1",
                title: "Lamp",
                status: "published",
                shipping_profile: { id: "sp_default" },
              },
            },
          ],
        }
      default:
        return { data: [] }
    }
  })

  const remoteQuery = jest.fn(async (queryObj: any) => {
    const entryPoint = queryObj?.entryPoint ?? Object.keys(queryObj ?? {})[0]
    if (entryPoint === "cart_promotion") {
      return []
    }
    if (!shippingOptionValid) {
      return []
    }
    const variables = queryObj?.variables ?? {}
    const itemTotal = variables?.calculated_price?.context?.item_total ?? 0
    const calculatedAmount =
      itemTotal >= freeShippingThreshold ? 0 : paidShippingAmount
    return [
      {
        id: "so_standard",
        name: "Standard Shipping",
        price_type: "flat",
        provider_id: "manual_manual",
        shipping_profile_id: "sp_default",
        service_zone: {
          fulfillment_set_id: "fuset_1",
          fulfillment_set: {
            type: "shipping",
            location: { id: "sloc_1" },
          },
        },
        calculated_price: {
          calculated_amount: calculatedAmount,
          is_calculated_price_tax_inclusive: shippingTaxInclusive,
        },
      },
    ]
  })

  const cartService = {
    listLineItems: jest.fn(async () => cartState.items.map((i) => ({ ...i }))),
    updateLineItems: jest.fn(async (updates: any[]) => updates),
    setLineItemTaxLines: jest.fn(async (_cartId: string, lines: any[]) => {
      cartState.items[0].tax_lines = lines
      recomputeCartTotals()
      return lines
    }),
    setShippingMethodTaxLines: jest.fn(
      async (_cartId: string, lines: any[]) => {
        for (const sm of cartState.shipping_methods) {
          sm.tax_lines = lines.filter((l) => l.shipping_method_id === sm.id)
        }
        recomputeCartTotals()
        return lines
      }
    ),
    listLineItemTaxLines: jest.fn(async () => []),
    listShippingMethodTaxLines: jest.fn(async () => []),
    upsertLineItemTaxLines: jest.fn(async (lines: any[]) => {
      cartState.items[0].tax_lines = lines
      recomputeCartTotals()
      return lines
    }),
    upsertShippingMethodTaxLines: jest.fn(async (lines: any[]) => {
      for (const taxLine of lines) {
        const sm = cartState.shipping_methods.find(
          (m) => m.id === taxLine.shipping_method_id
        )
        if (sm) {
          sm.tax_lines = [taxLine]
        }
      }
      recomputeCartTotals()
      return lines
    }),
    listLineItemAdjustments: jest.fn(async () => []),
    listShippingMethodAdjustments: jest.fn(async () => []),
    softDeleteLineItemAdjustments: jest.fn(async (ids: string[]) => {
      cartState.items[0].adjustments = cartState.items[0].adjustments.filter(
        (a: any) => !ids.includes(a.id)
      )
      recomputeCartTotals()
    }),
    softDeleteShippingMethodAdjustments: jest.fn(async (ids: string[]) => {
      for (const sm of cartState.shipping_methods) {
        sm.adjustments = (sm.adjustments ?? []).filter(
          (a) => !ids.includes(a.id)
        )
      }
      recomputeCartTotals()
    }),
    addLineItemAdjustments: jest.fn(async (adjustments: any[]) => {
      const created = adjustments.map((a, idx) => ({
        ...a,
        id: `liadj_${idx + 1}`,
      }))
      cartState.items[0].adjustments = created
      recomputeCartTotals()
      return created
    }),
    addShippingMethodAdjustments: jest.fn(async (adjustments: any[]) => {
      const created = adjustments.map((a, idx) => ({
        ...a,
        id: `smadj_${idx + 1}`,
      }))
      for (const adj of created) {
        const sm = cartState.shipping_methods.find(
          (m) => m.id === adj.shipping_method_id
        )
        if (sm) {
          sm.adjustments = [adj]
        }
      }
      recomputeCartTotals()
      return created
    }),
    listShippingMethods: jest.fn(async ({ id }: { id?: string[] } = {}) =>
      cartState.shipping_methods
        .filter((m) => !id || id.includes(m.id))
        .map((m) => ({ ...m }))
    ),
    restoreShippingMethods: jest.fn(async () => void 0),
    updateShippingMethods: jest.fn(async (updates: any[]) => {
      trace.push("shipping:update")
      captured.shippingUpdates.push(updates)
      for (const update of updates) {
        const sm = cartState.shipping_methods.find((m) => m.id === update.id)
        if (sm) {
          sm.amount = update.amount
          sm.name = update.name
          sm.is_tax_inclusive = update.is_tax_inclusive
        }
      }
      recomputeCartTotals()
      return updates
    }),
    softDeleteShippingMethods: jest.fn(async (ids: string[]) => {
      trace.push("shipping:delete")
      captured.shippingDeletes.push(ids)
      cartState.shipping_methods = cartState.shipping_methods.filter(
        (m) => !ids.includes(m.id)
      )
      recomputeCartTotals()
    }),
    retrieveCart: jest.fn(async () => cloneCart()),
  }

  const taxService = {
    getTaxLines: jest.fn(async (lines: any[]) => {
      const isShipping = lines.some((l) => "shipping_option_id" in l)
      if (isShipping) {
        trace.push("tax:shipping")
        captured.taxShippingCalls.push(lines)
        return lines.map((l) => ({
          shipping_line_id: l.id,
          name: "IVA Shipping",
          code: "IVA",
          rate: 22,
          provider_id: "system",
          unit_price: l.unit_price,
        }))
      }
      trace.push("tax:items")
      captured.taxItemCalls.push(lines)
      if (!itemTaxLines) {
        return []
      }
      return lines.map((l) => ({
        line_item_id: l.id,
        name: "IVA Item",
        code: "IVA",
        rate: 22,
        provider_id: "system",
      }))
    }),
  }

  const promotionService = {
    computeActions: jest.fn(async (codes: string[], context: any) => {
      trace.push("promo:computeActions")
      captured.computeActionsCalls.push({
        codes,
        itemTaxLines: context.items?.[0]?.tax_lines?.length ?? 0,
        shippingAmounts: (context.shipping_methods ?? []).map(
          (m: any) => m.amount
        ),
        shippingSubtotals: (context.shipping_methods ?? []).map(
          (m: any) => m.subtotal ?? m.amount
        ),
      })

      const actions: any[] = []
      const itemPromo = activePromotions.find(
        (p) =>
          p.application_method.target_type ===
            ApplicationMethodTargetType.ITEMS &&
          (p.is_automatic || codes.includes(p.code))
      )
      if (itemPromo) {
        for (const existing of context.items?.[0]?.adjustments ?? []) {
          actions.push({
            action: ComputedActions.REMOVE_ITEM_ADJUSTMENT,
            adjustment_id: existing.id,
            code: existing.code,
          })
        }
        actions.push({
          action: ComputedActions.ADD_ITEM_ADJUSTMENT,
          item_id: "li_1",
          amount: itemPromoDiscount,
          code: itemPromo.code,
        })
      }

      const shippingPromo = activePromotions.find(
        (p) =>
          p.application_method.target_type ===
            ApplicationMethodTargetType.SHIPPING_METHODS &&
          (p.is_automatic || codes.includes(p.code))
      )
      for (const sm of context.shipping_methods ?? []) {
        for (const existing of sm.adjustments ?? []) {
          actions.push({
            action: ComputedActions.REMOVE_SHIPPING_METHOD_ADJUSTMENT,
            adjustment_id: existing.id,
            code: existing.code,
          })
        }
        const methodSubtotal = sm.subtotal ?? sm.amount
        if (shippingPromo && methodSubtotal > 0) {
          actions.push({
            action: ComputedActions.ADD_SHIPPING_METHOD_ADJUSTMENT,
            shipping_method_id: sm.id,
            amount: methodSubtotal,
            code: shippingPromo.code,
          })
        }
      }

      return actions
    }),
  }

  const paymentService = {
    updatePaymentCollections: jest.fn(async (selector: any, update: any) => {
      trace.push("payment:update")
      captured.paymentUpdates.push({ selector, update })
      if (cartState.payment_collection) {
        cartState.payment_collection.amount = update.amount
        cartState.payment_collection.raw_amount = update.amount
      }
      return [cartState.payment_collection]
    }),
    listPaymentCollections: jest.fn(async () =>
      cartState.payment_collection ? [cartState.payment_collection] : []
    ),
    deletePaymentSession: jest.fn(async () => void 0),
  }

  const remoteLink = {
    list: jest.fn(async () => []),
    create: jest.fn(async () => []),
    dismiss: jest.fn(async () => []),
  }

  const lockingService = {
    acquire: jest.fn(async (keys: string | string[]) => {
      captured.lockAcquires.push(...[keys].flat())
    }),
    release: jest.fn(async (keys: string | string[]) => {
      captured.lockReleases.push(...[keys].flat())
    }),
  }

  const container = createContainer() as unknown as MedusaContainer
  container.register({
    [ContainerRegistrationKeys.QUERY]: asValue({ graph }),
    [ContainerRegistrationKeys.REMOTE_QUERY]: asValue(remoteQuery),
    [ContainerRegistrationKeys.LINK]: asValue(remoteLink),
    [ContainerRegistrationKeys.REMOTE_LINK]: asValue(remoteLink),
    [ContainerRegistrationKeys.LOGGER]: asValue({
      warn: jest.fn(),
      error: jest.fn(),
      info: jest.fn(),
      debug: jest.fn(),
    }),
    [Modules.CART]: asValue(cartService),
    [Modules.TAX]: asValue(taxService),
    [Modules.PROMOTION]: asValue(promotionService),
    [Modules.PAYMENT]: asValue(paymentService),
    [Modules.LOCKING]: asValue(lockingService),
    [Modules.FULFILLMENT]: asValue({
      calculateShippingOptionsPrices: jest.fn(async () => []),
    }),
    [Modules.PRICING]: asValue({
      calculatePrices: jest.fn(async ({ id }: { id: string[] }) =>
        id.map((priceSetId) => ({
          id: priceSetId,
          calculated_amount: 5500,
          is_calculated_price_tax_inclusive: false,
        }))
      ),
    }),
  })

  return {
    container,
    cartState,
    trace,
    captured,
    mocks: {
      graph,
      remoteQuery,
      cartService,
      taxService,
      promotionService,
      paymentService,
      lockingService,
    },
  }
}

describe("refreshCartItemsWorkflow ordering and shipping deduplication", () => {
  let beforePaymentHandler: (() => Promise<any>) | undefined

  beforeAll(() => {
    ;(refreshCartItemsWorkflow.hooks as any).beforeRefreshingPaymentCollection(
      async () => {
        if (beforePaymentHandler) {
          return await beforePaymentHandler()
        }
        return new StepResponse([], null)
      }
    )
  })

  afterEach(() => {
    beforePaymentHandler = undefined
  })

  it("skips shipping workflows completely when shipping_methods is empty (CART-H1)", async () => {
    const harness = buildRefreshTestHarness({
      initialShippingMethods: [],
      activePromotions: [
        {
          id: "promo_item",
          code: "ITEM1500",
          application_method: {
            target_type: ApplicationMethodTargetType.ITEMS,
          },
        },
      ],
    })

    await refreshCartItemsWorkflow(harness.container).run({
      input: {
        cart_id: "cart_1",
        promo_codes: ["ITEM1500"],
      },
    })

    expect(harness.captured.shippingUpdates).toHaveLength(0)
    expect(harness.captured.shippingDeletes).toHaveLength(0)
    expect(
      harness.mocks.remoteQuery.mock.calls.filter(
        ([arg]) => arg?.entryPoint !== "cart_promotion"
      )
    ).toHaveLength(0)
    expect(harness.captured.computeActionsCalls).toHaveLength(1)
    expect(harness.captured.paymentUpdates).toHaveLength(0)
  })

  it("runs item taxes -> promotions -> single shipping refresh -> shipping taxes with repriced amount, skipping 2nd promo pass when no shipping promo exists", async () => {
    const harness = buildRefreshTestHarness({
      initialShippingMethods: [
        {
          id: "sm_1",
          name: "Standard Shipping",
          shipping_option_id: "so_standard",
          amount: 0,
        },
      ],
      activePromotions: [
        {
          id: "promo_item",
          code: "ITEM1500",
          application_method: {
            target_type: ApplicationMethodTargetType.ITEMS,
          },
        },
      ],
      freeShippingThreshold: 5000,
      itemPromoDiscount: 1500,
    })

    await refreshCartItemsWorkflow(harness.container).run({
      input: {
        cart_id: "cart_1",
        items: [harness.cartState.items[0]],
        promo_codes: ["ITEM1500"],
      },
    })

    // Exact execution order: item taxes before promo, single shipping refresh
    // after promo, shipping taxes after shipping refresh, NO 2nd promo pass.
    expect(harness.trace).toEqual([
      "tax:items",
      "promo:computeActions",
      "shipping:update",
      "tax:shipping",
    ])
    // Item taxes were already persisted before promotions computed adjustments.
    expect(harness.captured.computeActionsCalls[0].itemTaxLines).toBe(1)
    // Shipping refresh ran ONCE and repriced from 0 -> 1000 (item_total dropped 5500 -> 4000).
    expect(harness.captured.shippingUpdates).toHaveLength(1)
    expect(harness.captured.shippingUpdates[0][0].amount).toBe(1000)
    // Shipping tax lines received the repriced 1000 amount, NOT stale 0.
    expect(harness.captured.taxShippingCalls).toHaveLength(1)
    expect(harness.captured.taxShippingCalls[0][0].unit_price).toBe(1000)
    // No second promotion pass since only an item-targeted promo exists.
    expect(harness.captured.computeActionsCalls).toHaveLength(1)
  })

  it("triggers a second promotion pass after shipping taxes ONLY when shipping changed and a shipping-targeted promo exists", async () => {
    const harness = buildRefreshTestHarness({
      initialShippingMethods: [
        {
          id: "sm_1",
          name: "Standard Shipping",
          shipping_option_id: "so_standard",
          amount: 0,
        },
      ],
      activePromotions: [
        {
          id: "promo_item",
          code: "ITEM1500",
          application_method: {
            target_type: ApplicationMethodTargetType.ITEMS,
          },
        },
        {
          id: "promo_ship",
          code: "FREESHIP",
          application_method: {
            target_type: ApplicationMethodTargetType.SHIPPING_METHODS,
          },
        },
      ],
      freeShippingThreshold: 5000,
      itemPromoDiscount: 1500,
    })

    await refreshCartItemsWorkflow(harness.container).run({
      input: {
        cart_id: "cart_1",
        promo_codes: ["ITEM1500", "FREESHIP"],
      },
    })

    expect(harness.trace).toEqual([
      "promo:computeActions",
      "shipping:update",
      "tax:shipping",
      "promo:computeActions",
    ])
    // First pass saw shipping amount 0; second pass saw repriced 1000.
    expect(harness.captured.computeActionsCalls[0].shippingAmounts).toEqual([0])
    expect(harness.captured.computeActionsCalls[1].shippingAmounts).toEqual([
      1000,
    ])
    // Shipping adjustment applied on the second pass.
    expect(harness.cartState.shipping_methods[0].adjustments).toEqual([
      expect.objectContaining({ code: "FREESHIP", amount: 1000 }),
    ])
  })

  it("triggers a second promotion pass when shipping price changes and an automatic shipping-targeted promo exists", async () => {
    const harness = buildRefreshTestHarness({
      initialShippingMethods: [
        {
          id: "sm_1",
          name: "Standard Shipping",
          shipping_option_id: "so_standard",
          amount: 0,
        },
      ],
      activePromotions: [
        {
          id: "promo_item",
          code: "ITEM1500",
          application_method: {
            target_type: ApplicationMethodTargetType.ITEMS,
          },
        },
        {
          id: "promo_auto_ship",
          code: "AUTO_SHIP",
          is_automatic: true,
          application_method: {
            target_type: ApplicationMethodTargetType.SHIPPING_METHODS,
          },
        },
      ],
    })

    await refreshCartItemsWorkflow(harness.container).run({
      input: {
        cart_id: "cart_1",
        promo_codes: ["ITEM1500"],
      },
    })

    expect(harness.trace).toEqual([
      "promo:computeActions",
      "shipping:update",
      "tax:shipping",
      "promo:computeActions",
    ])
  })

  it("skips the second promotion pass when shipping price does not change and no shipping taxes apply", async () => {
    const harness = buildRefreshTestHarness({
      automaticTaxes: false,
      initialShippingMethods: [
        {
          id: "sm_1",
          name: "Standard Shipping",
          shipping_option_id: "so_standard",
          amount: 1000,
        },
      ],
      activePromotions: [
        {
          id: "promo_item",
          code: "ITEM1500",
          application_method: {
            target_type: ApplicationMethodTargetType.ITEMS,
          },
        },
        {
          id: "promo_ship",
          code: "FREESHIP",
          application_method: {
            target_type: ApplicationMethodTargetType.SHIPPING_METHODS,
          },
        },
      ],
      freeShippingThreshold: 5000,
      itemPromoDiscount: 1500,
    })

    await refreshCartItemsWorkflow(harness.container).run({
      input: {
        cart_id: "cart_1",
        shipping_methods: [harness.cartState.shipping_methods[0]],
        promo_codes: ["ITEM1500", "FREESHIP"],
      },
    })

    expect(harness.trace).toEqual(["promo:computeActions", "shipping:update"])
    expect(harness.captured.computeActionsCalls).toHaveLength(1)
  })

  it("recomputes shipping promo against post-tax subtotal when newly added tax-inclusive shipping lands tax lines", async () => {
    const harness = buildRefreshTestHarness({
      automaticTaxes: true,
      shippingTaxInclusive: true,
      paidShippingAmount: 1220,
      freeShippingThreshold: 5000,
      itemPromoDiscount: 1500,
      initialShippingMethods: [
        {
          id: "sm_1",
          name: "Standard Shipping",
          shipping_option_id: "so_standard",
          amount: 1220,
          is_tax_inclusive: true,
          tax_lines: [],
        },
      ],
      activePromotions: [
        {
          id: "promo_item",
          code: "ITEM1500",
          application_method: {
            target_type: ApplicationMethodTargetType.ITEMS,
          },
        },
        {
          id: "promo_ship",
          code: "FREESHIP",
          application_method: {
            target_type: ApplicationMethodTargetType.SHIPPING_METHODS,
          },
        },
      ],
    })

    await refreshCartItemsWorkflow(harness.container).run({
      input: {
        cart_id: "cart_1",
        shipping_methods: [harness.cartState.shipping_methods[0]],
        promo_codes: ["ITEM1500", "FREESHIP"],
      },
    })

    // Pass 1 ran before tax lines landed (gross subtotal 1220); shipping price
    // did not move (1220 -> 1220), then upsert-shipping-tax-lines landed 22%
    // IVA (subtotal 1000), and pass 2 recomputed the shipping discount to 1000.
    expect(harness.trace).toEqual([
      "promo:computeActions",
      "shipping:update",
      "tax:shipping",
      "promo:computeActions",
    ])
    expect(harness.captured.computeActionsCalls[0].shippingSubtotals).toEqual([
      1220,
    ])
    expect(harness.captured.computeActionsCalls[1].shippingSubtotals).toEqual([
      1000,
    ])
    expect(harness.cartState.shipping_methods[0].adjustments).toEqual([
      expect.objectContaining({ code: "FREESHIP", amount: 1000 }),
    ])
  })

  it("re-runs promotions when existing shipping adjustments exist and shipping drops to 0 without querying promotion table", async () => {
    const harness = buildRefreshTestHarness({
      freeShippingThreshold: 5000,
      initialShippingMethods: [
        {
          id: "sm_1",
          name: "Standard Shipping",
          shipping_option_id: "so_standard",
          amount: 1000,
          adjustments: [{ id: "smadj_old", code: "FREESHIP", amount: 1000 }],
        },
      ],
      activePromotions: [
        {
          id: "promo_ship",
          code: "FREESHIP",
          application_method: {
            target_type: ApplicationMethodTargetType.SHIPPING_METHODS,
          },
        },
      ],
    })

    await refreshCartItemsWorkflow(harness.container).run({
      input: {
        cart_id: "cart_1",
        promo_codes: ["FREESHIP"],
      },
    })

    expect(harness.trace).toEqual([
      "promo:computeActions",
      "shipping:update",
      "tax:shipping",
      "promo:computeActions",
    ])
    // Shipping dropped 1000 -> 0 and stale adjustment was removed on pass 2.
    expect(harness.cartState.shipping_methods[0].amount).toBe(0)
    expect(harness.cartState.shipping_methods[0].adjustments).toEqual([])
    // Because hasExistingShippingAdjustments was true, get-shipping-targeted-promotions
    // did not need to query the promotion table with $or.
    expect(
      harness.captured.promotionQueries.filter((f) => Boolean(f?.$or))
    ).toHaveLength(0)
  })

  it("handles force_refresh + force_tax_calculation and upserts repriced shipping tax lines", async () => {
    const harness = buildRefreshTestHarness({
      automaticTaxes: false,
      freeShippingThreshold: 5000,
      itemPromoDiscount: 1500,
      initialShippingMethods: [
        {
          id: "sm_1",
          name: "Standard Shipping",
          shipping_option_id: "so_standard",
          amount: 0,
        },
      ],
      activePromotions: [
        {
          id: "promo_item",
          code: "ITEM1500",
          application_method: {
            target_type: ApplicationMethodTargetType.ITEMS,
          },
        },
      ],
    })

    await refreshCartItemsWorkflow(harness.container).run({
      input: {
        cart_id: "cart_1",
        force_refresh: true,
        force_tax_calculation: true,
        promo_codes: ["ITEM1500"],
      },
    })

    // Shipping repriced 0 -> 1000, so shipping tax lines were upserted with
    // force_tax_calculation: true and unit_price: 1000.
    expect(harness.captured.shippingUpdates).toHaveLength(1)
    expect(harness.captured.taxShippingCalls).toHaveLength(1)
    expect(harness.captured.taxShippingCalls[0][0].unit_price).toBe(1000)
    expect(harness.captured.computeActionsCalls).toHaveLength(1)
  })

  it("upserts shipping tax lines only for surviving methods when one method is removed and another survives", async () => {
    const harness = buildRefreshTestHarness({
      freeShippingThreshold: 5000,
      itemPromoDiscount: 1500,
      initialShippingMethods: [
        {
          id: "sm_invalid",
          name: "Removed Option",
          shipping_option_id: "so_deleted",
          amount: 500,
        },
        {
          id: "sm_valid",
          name: "Standard Shipping",
          shipping_option_id: "so_standard",
          amount: 0,
        },
      ],
      activePromotions: [
        {
          id: "promo_item",
          code: "ITEM1500",
          application_method: {
            target_type: ApplicationMethodTargetType.ITEMS,
          },
        },
      ],
    })

    await refreshCartItemsWorkflow(harness.container).run({
      input: {
        cart_id: "cart_1",
        promo_codes: ["ITEM1500"],
      },
    })

    expect(harness.captured.shippingDeletes).toEqual([["sm_invalid"]])
    expect(harness.captured.shippingUpdates).toHaveLength(1)
    expect(harness.captured.shippingUpdates[0]).toEqual([
      expect.objectContaining({ id: "sm_valid", amount: 1000 }),
    ])
    expect(harness.captured.taxShippingCalls).toHaveLength(1)
    expect(harness.captured.taxShippingCalls[0]).toEqual([
      expect.objectContaining({ id: "sm_valid", unit_price: 1000 }),
    ])
  })

  it("skips shipping tax upsert when refreshCartShippingMethodsWorkflow removes an invalid shipping method", async () => {
    const harness = buildRefreshTestHarness({
      initialShippingMethods: [
        {
          id: "sm_1",
          name: "Invalid Shipping",
          shipping_option_id: "so_deleted",
          amount: 1000,
        },
      ],
      shippingOptionValid: false,
    })

    await refreshCartItemsWorkflow(harness.container).run({
      input: {
        cart_id: "cart_1",
        shipping_methods: [harness.cartState.shipping_methods[0]],
      },
    })

    expect(harness.captured.shippingDeletes).toEqual([["sm_1"]])
    expect(harness.captured.taxShippingCalls).toHaveLength(0)
  })

  it("never passes pre-promotion refetchedCart totals into loyalty or payment-collection math", async () => {
    const harness = buildRefreshTestHarness({
      initialShippingMethods: [
        {
          id: "sm_1",
          name: "Standard Shipping",
          shipping_option_id: "so_standard",
          amount: 0,
        },
      ],
      activePromotions: [
        {
          id: "promo_item",
          code: "ITEM1500",
          application_method: {
            target_type: ApplicationMethodTargetType.ITEMS,
          },
        },
      ],
      paymentCollection: {
        id: "paycol_1",
        amount: 5500,
        raw_amount: 5500,
        currency_code: "uyu",
        payment_sessions: [],
      },
      freeShippingThreshold: 5000,
      itemPromoDiscount: 1500,
    })

    // Simulate the loyalty beforeRefreshingPaymentCollection hook reading the
    // cart from the database right before payment-collection refresh.
    beforePaymentHandler = async () => {
      harness.trace.push("loyalty:beforePaymentCollection")
      harness.captured.beforePaymentTotals.push(harness.cartState.total)
      return new StepResponse([], null)
    }

    await refreshCartItemsWorkflow(harness.container).run({
      input: {
        cart_id: "cart_1",
        promo_codes: ["ITEM1500"],
      },
    })

    // Initial pre-promotion refetchedCart total was 5500.
    // After 1500 item discount (4000) + repriced shipping (1000), final total is 5000.
    expect(harness.trace).toEqual([
      "promo:computeActions",
      "shipping:update",
      "tax:shipping",
      "loyalty:beforePaymentCollection",
      "payment:update",
    ])
    expect(harness.captured.beforePaymentTotals).toEqual([5000])
    expect(harness.captured.paymentUpdates).toEqual([
      {
        selector: { id: "paycol_1" },
        update: { amount: 5000, currency_code: "uyu" },
      },
    ])
  })
})

// Pagly: the shipping refresh after an add judges by the items' shipping
// profiles and the methods' options; its prices come from
// listShippingOptionsForCartWithPricingWorkflow, which reads the cart itself.
// The cart the refresh read after the add is handed to it, and read again only
// when something written after that read changed it: item tax lines or
// promotions (a forced refresh rewrites both).
describe("refreshCartItemsWorkflow: the cart the shipping refresh judges by", () => {
  /** The shipping refresh's own read of the cart, told by the fields it asks for. */
  const shippingRefreshReads = (graph: jest.Mock) =>
    graph.mock.calls.filter(
      ([args]) =>
        args?.entity === "cart" &&
        JSON.stringify(args?.fields) ===
          JSON.stringify(refreshCartShippingMethodsCartFields)
    ).length

  /** The shipping refresh reading the cart's methods again, alone. */
  const freshMethodReads = (harness: ReturnType<typeof buildRefreshTestHarness>) =>
    harness.mocks.cartService.listShippingMethods.mock.calls.filter(
      ([filters]: any[]) => filters?.cart_id === "cart_1"
    ).length

  const shippedCart = (
    opts: Parameters<typeof buildRefreshTestHarness>[0],
    amount = 0
  ) =>
    buildRefreshTestHarness({
      initialShippingMethods: [
        {
          id: "sm_1",
          name: "Standard Shipping",
          shipping_option_id: "so_standard",
          amount,
          data: {},
        },
      ],
      ...opts,
    })

  it("hands in the cart it read and reads only the methods again, on an add", async () => {
    const harness = shippedCart({ itemTaxLines: false })

    await refreshCartItemsWorkflow(harness.container).run({
      input: { cart_id: "cart_1", items: [harness.cartState.items[0]] },
    })

    expect(shippingRefreshReads(harness.mocks.graph)).toBe(0)
    expect(freshMethodReads(harness)).toBe(1)
    // 5500 is over the 5000 threshold: shipping stays free.
    expect(harness.captured.shippingUpdates).toHaveLength(1)
    expect(harness.captured.shippingUpdates[0][0].amount).toBe(0)
  })

  it.each([
    ["item tax lines are written", { itemTaxLines: true }, {}],
    ["the add carries promotion codes", { itemTaxLines: false }, { promo_codes: [] }],
  ])("reads only the methods again when %s", async (_name, opts, extra) => {
    const harness = shippedCart(opts)

    await refreshCartItemsWorkflow(harness.container).run({
      input: { cart_id: "cart_1", items: [harness.cartState.items[0]], ...extra },
    })

    expect(shippingRefreshReads(harness.mocks.graph)).toBe(0)
    expect(freshMethodReads(harness)).toBe(1)
  })

  it("makes shipping free when the add takes the cart over the threshold, and redoes its tax", async () => {
    // Paid (1000) when the cart was under 5000; the add takes it to 5500.
    const harness = shippedCart({ itemTaxLines: false, freeShippingThreshold: 5000 }, 1000)

    await refreshCartItemsWorkflow(harness.container).run({
      input: { cart_id: "cart_1", items: [harness.cartState.items[0]] },
    })

    expect(harness.captured.shippingUpdates[0][0].amount).toBe(0)
    expect(harness.captured.taxShippingCalls).toHaveLength(1)
  })

  it("crosses the free-shipping threshold by the cart as stored, not as it was read before the item steps", async () => {
    // Paid shipping (1000) under a 6000 threshold on a 5500 cart. While the
    // item tax call runs, another request makes it 11000 and reprices the
    // method to free. The refresh must judge by the cart as stored: the
    // method is already free, so nothing changed and shipping tax lines are
    // not redone. A refresh that judged by the cart read before the item
    // steps would see 1000 -> 0 and call it a change.
    const harness = shippedCart({ itemTaxLines: false, freeShippingThreshold: 6000 }, 1000)
    const getTaxLines = harness.mocks.taxService.getTaxLines.getMockImplementation()!
    harness.mocks.taxService.getTaxLines.mockImplementation(async (lines: any[]) => {
      if (!lines.some((line) => "shipping_option_id" in line)) {
        harness.cartState.items[0].quantity = 2
        harness.cartState.items[0].total = 11000
        harness.cartState.item_total = 11000
        harness.cartState.shipping_methods[0].amount = 0
      }
      return getTaxLines(lines)
    })

    await refreshCartItemsWorkflow(harness.container).run({
      input: { cart_id: "cart_1", items: [harness.cartState.items[0]] },
    })

    expect(harness.captured.taxItemCalls).toHaveLength(1)
    expect(harness.captured.shippingUpdates[0][0].amount).toBe(0)
    expect(harness.captured.taxShippingCalls).toHaveLength(0)
  })

  // updateLineItemInCartWorkflow and updateLineItemsInCartWorkflow write the
  // lines first, then refresh with the cart id alone.
  it("hands the cart it read to the refresh on a line update that writes nothing after the read", async () => {
    const harness = shippedCart({ itemTaxLines: false })

    await refreshCartItemsWorkflow(harness.container).run({
      input: { cart_id: "cart_1" },
    })

    expect(harness.captured.taxItemCalls).toHaveLength(0)
    expect(harness.captured.computeActionsCalls).toHaveLength(0)
    expect(shippingRefreshReads(harness.mocks.graph)).toBe(0)
    expect(freshMethodReads(harness)).toBe(0)
    expect(harness.captured.shippingUpdates[0][0].amount).toBe(0)
  })

  it("reads only the methods again on a line update of a cart with promotions, which are written after the read", async () => {
    const harness = shippedCart({
      itemTaxLines: false,
      initialPromotions: [{ id: "promo_item", code: "ITEM1500" }],
      activePromotions: [
        {
          id: "promo_item",
          code: "ITEM1500",
          application_method: { target_type: ApplicationMethodTargetType.ITEMS },
        },
      ],
    })

    await refreshCartItemsWorkflow(harness.container).run({
      input: { cart_id: "cart_1" },
    })

    expect(harness.captured.computeActionsCalls).toHaveLength(1)
    expect(shippingRefreshReads(harness.mocks.graph)).toBe(0)
    expect(freshMethodReads(harness)).toBe(1)
    // 5500 - 1500 is under the 5000 threshold: shipping is paid again.
    expect(harness.captured.shippingUpdates[0][0].amount).toBe(1000)
  })

  it("judges the methods by their amounts as stored on a forced refresh", async () => {
    // Free shipping (0) was stored by another request after the cart was read
    // at 1000: the refresh reads the methods again, sees 0 = the price on a
    // cart over the threshold, and calls nothing changed.
    const harness = shippedCart({ itemTaxLines: false, freeShippingThreshold: 5000 }, 1000)
    const getTaxLines = harness.mocks.taxService.getTaxLines.getMockImplementation()!
    harness.mocks.taxService.getTaxLines.mockImplementation(async (lines: any[]) => {
      if (!lines.some((line) => "shipping_option_id" in line)) {
        harness.cartState.shipping_methods[0].amount = 0
      }
      return getTaxLines(lines)
    })

    await refreshCartItemsWorkflow(harness.container).run({
      input: { cart_id: "cart_1", force_refresh: true },
    })

    expect(freshMethodReads(harness)).toBe(1)
    expect(harness.captured.shippingUpdates[0]).toEqual([expect.objectContaining({ id: "sm_1", amount: 0 })])
    expect(harness.cartState.shipping_methods.map((method) => method.amount)).toEqual([0])
  })

  it("reads only the methods again on a forced refresh", async () => {
    const harness = shippedCart({ itemTaxLines: false })

    await refreshCartItemsWorkflow(harness.container).run({
      input: { cart_id: "cart_1", force_refresh: true },
    })

    expect(shippingRefreshReads(harness.mocks.graph)).toBe(0)
    expect(freshMethodReads(harness)).toBe(1)
  })
})

describe("repriceCartShippingAfterPromotionsWorkflow", () => {
  it("upserts shipping tax lines on reprice and skips 2nd promo pass when no shipping-targeted promo exists", async () => {
    const harness = buildRefreshTestHarness({
      initialShippingMethods: [
        {
          id: "sm_1",
          name: "Standard Shipping",
          shipping_option_id: "so_standard",
          amount: 0,
        },
      ],
      activePromotions: [
        {
          id: "promo_item",
          code: "ITEM1500",
          application_method: {
            target_type: ApplicationMethodTargetType.ITEMS,
          },
        },
      ],
    })

    // Simulate item total already discounted below threshold by pass 1.
    harness.cartState.items[0].total = 4000
    harness.cartState.item_total = 4000

    const { result } = await repriceCartShippingAfterPromotionsWorkflow(
      harness.container
    ).run({
      input: {
        cart_id: "cart_1",
        promo_codes: ["ITEM1500"],
        action: PromotionActions.ADD,
      },
    })

    expect(result).toEqual({ changed: true, skipped_promo_codes: [] })
    expect(harness.trace).toEqual(["shipping:update", "tax:shipping"])
    expect(harness.captured.taxShippingCalls[0][0].unit_price).toBe(1000)
    expect(harness.captured.computeActionsCalls).toHaveLength(0)
  })

  it("runs 2nd promo pass after shipping tax lines when a shipping-targeted promo is in promo_codes", async () => {
    const harness = buildRefreshTestHarness({
      initialShippingMethods: [
        {
          id: "sm_1",
          name: "Standard Shipping",
          shipping_option_id: "so_standard",
          amount: 0,
        },
      ],
      activePromotions: [
        {
          id: "promo_ship",
          code: "FREESHIP",
          application_method: {
            target_type: ApplicationMethodTargetType.SHIPPING_METHODS,
          },
        },
      ],
    })

    harness.cartState.items[0].total = 4000
    harness.cartState.item_total = 4000

    const { result } = await repriceCartShippingAfterPromotionsWorkflow(
      harness.container
    ).run({
      input: {
        cart_id: "cart_1",
        promo_codes: ["FREESHIP"],
        action: PromotionActions.ADD,
      },
    })

    expect(result.changed).toBe(true)
    expect(harness.trace).toEqual([
      "shipping:update",
      "tax:shipping",
      "promo:computeActions",
    ])
    expect(harness.captured.computeActionsCalls).toHaveLength(1)
  })

  it("skips shipping refresh when a cart holds an option-less shipping method", async () => {
    const harness = buildRefreshTestHarness({
      initialShippingMethods: [
        {
          id: "sm_custom",
          name: "Manual shipping",
          shipping_option_id: null,
          amount: 500,
        },
      ],
    })

    const { result } = await repriceCartShippingAfterPromotionsWorkflow(
      harness.container
    ).run({
      input: {
        cart_id: "cart_1",
        promo_codes: [],
        action: PromotionActions.ADD,
      },
    })

    expect(result).toEqual({ changed: false, skipped_promo_codes: [] })
    expect(harness.trace).toEqual([])
  })

  it("runs 2nd promo pass when existing shipping adjustments exist even without shipping promo in input.promo_codes", async () => {
    const harness = buildRefreshTestHarness({
      freeShippingThreshold: 5000,
      initialShippingMethods: [
        {
          id: "sm_1",
          name: "Standard Shipping",
          shipping_option_id: "so_standard",
          amount: 1000,
          adjustments: [{ id: "smadj_old", code: "FREESHIP", amount: 1000 }],
        },
      ],
      activePromotions: [],
    })

    const { result } = await repriceCartShippingAfterPromotionsWorkflow(
      harness.container
    ).run({
      input: {
        cart_id: "cart_1",
        promo_codes: [],
        action: PromotionActions.REMOVE,
      },
    })

    expect(result.changed).toBe(true)
    expect(harness.trace).toEqual([
      "shipping:update",
      "tax:shipping",
      "promo:computeActions",
    ])
    expect(harness.cartState.shipping_methods[0].amount).toBe(0)
    expect(harness.cartState.shipping_methods[0].adjustments).toEqual([])
  })
})
