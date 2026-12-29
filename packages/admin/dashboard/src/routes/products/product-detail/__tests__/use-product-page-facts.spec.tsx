// @vitest-environment jsdom
import { renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.__BACKEND_URL__ = "http://localhost:9000"
  g.__AUTH_TYPE__ = "session"
  g.__JWT_TOKEN_STORAGE_KEY__ = ""
})

const state = vi.hoisted(() => ({
  variantOptions: [] as unknown[],
  variantQueries: [] as { fields: string }[],
  store: { store: undefined as unknown, isPending: true },
  lists: [] as unknown[],
  listPrices: {} as Record<string, unknown[]>,
  variants: undefined as unknown[] | undefined,
  offerFields: [] as string[],
  regions: undefined as unknown[] | undefined,
  locations: undefined as unknown[] | undefined,
}))

vi.mock("../../../../hooks/api/products", () => ({
  useProductVariants: (
    _id: string,
    query: { fields: string },
    options: unknown
  ) => {
    state.variantQueries.push(query)
    state.variantOptions.push(options)
    return {
      variants: state.variants ?? [
        {
          id: "v1",
          inventory_items: [
            { inventory: { location_levels: [{ location_id: "sloc_1" }] } },
          ],
        },
      ],
      isPending: false,
    }
  },
}))
vi.mock("../../../../hooks/api/store", () => ({ useStore: () => state.store }))
vi.mock("../../../../hooks/api/stock-locations", () => ({
  useStockLocations: () => ({ stock_locations: state.locations }),
}))
vi.mock("../../../../hooks/api/regions", () => ({
  useRegions: (_query: unknown, options: { enabled: boolean }) => ({
    regions: options.enabled ? state.regions : undefined,
  }),
}))
// As the route answers: a list's rules are built from its `price_list_rules`,
// and come empty when those weren't asked for.
vi.mock("../../../../hooks/api/price-lists", () => ({
  usePriceLists: ({ fields }: { fields: string }) => {
    const asked = fields.split(",")
    const withRules = ["attribute", "value"].every((field) =>
      asked.includes(`price_list_rules.${field}`)
    )
    return {
      price_lists: (state.lists as { rules?: object }[]).map((list) => ({
        ...list,
        rules: withRules ? list.rules : {},
      })),
    }
  },
}))
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useQueries: ({
    queries,
  }: {
    queries: { queryKey: unknown[]; queryFn: () => unknown }[]
  }) =>
    queries.map((q) => {
      q.queryFn()
      return {
        data: { prices: state.listPrices[String(q.queryKey.at(-1))] ?? [] },
      }
    }),
}))
vi.mock("../../../../lib/client", () => ({
  sdk: {
    admin: {
      priceList: {
        prices: (_id: string, query: { fields: string }) => {
          state.offerFields.push(query.fields)
        },
      },
    },
  },
}))

import { useProductPageFacts } from "../use-product-page-facts"

afterEach(() => {
  state.variantOptions = []
  state.variantQueries = []
  state.store = { store: undefined, isPending: true }
  state.lists = []
  state.listPrices = {}
  state.variants = undefined
  state.offerFields = []
  state.regions = undefined
  state.locations = undefined
})

const STORE = {
  store: { supported_currencies: [{ currency_code: "uyu", is_default: true }] },
  isPending: false,
}

describe("useProductPageFacts", () => {
  // Naming fields without a "+" leaves out every default one.
  it("asks for each variant's SKU and its three codes", () => {
    renderHook(() => useProductPageFacts({ id: "prod_1" } as any, null))
    expect(state.variantQueries[0].fields.split(",")).toEqual(
      expect.arrayContaining(["sku", "barcode", "ean", "upc"])
    )
  })

  it("never shows the previous product's variants while this one's load", () => {
    renderHook(() => useProductPageFacts({ id: "prod_1" } as any, null))
    expect(
      (state.variantOptions[0] as { placeholderData?: unknown } | undefined)
        ?.placeholderData
    ).toBeUndefined()
  })

  it("is pending until the store's currency is known", () => {
    const { result, rerender } = renderHook(() =>
      useProductPageFacts({ id: "prod_1" } as any, null)
    )
    expect(result.current.isPending).toBe(true)

    state.store = STORE
    rerender()
    expect(result.current.isPending).toBe(false)
    expect(result.current.currency).toBe("uyu")
  })

  it("counts the places this product is stocked in", () => {
    const { result } = renderHook(() =>
      useProductPageFacts({ id: "prod_1" } as any, null)
    )
    expect(result.current.places).toBe(1)
  })

  it("reads each running offer's prices by variant", () => {
    state.store = STORE
    state.lists = [
      {
        id: "plist_1",
        title: "Black Week",
        type: "sale",
        status: "active",
        ends_at: null,
        rules: {},
      },
    ]
    state.listPrices = {
      plist_1: [
        {
          amount: 990,
          currency_code: "uyu",
          price_set: { variant: { id: "v1" } },
        },
      ],
    }
    const { result } = renderHook(() =>
      useProductPageFacts({ id: "prod_1" } as any, null)
    )
    expect(result.current.sales.get("v1")).toEqual({
      amount: 990,
      offer: "Black Week",
      ends_at: null,
      type: "sale",
    })
  })

  // Sujetalibros at $ 6.000 read "$ 5.400", which only the club's members pay.
  it("leaves out a list for one customer group: not everybody pays it", () => {
    state.store = STORE
    state.lists = [
      {
        id: "plist_members",
        title: "Beneficio del club",
        type: "override",
        status: "active",
        ends_at: null,
        rules: { "customer.groups.id": ["cusgroup_1"] },
      },
    ]
    state.listPrices = {
      plist_members: [
        {
          amount: 5400,
          currency_code: "uyu",
          price_set: { variant: { id: "v1" } },
        },
      ],
    }
    const { result } = renderHook(() =>
      useProductPageFacts({ id: "prod_1" } as any, null)
    )
    expect(result.current.sales.size).toBe(0)
  })

  const UY = { id: "reg_uy", currency_code: "uyu" }
  const REST = { id: "reg_rest", currency_code: "UYU" }
  const BR = { id: "reg_br", currency_code: "brl" }
  const GROUP = { "customer.groups.id": ["cusgroup_1"] }

  it.each([
    ["the only region with its currency", { region_id: ["reg_uy"] }, [UY, BR], 5400],
    ["every region with its currency", { region_id: ["reg_uy", "reg_rest"] }, [UY, REST], 5400],
    ["one of two regions with its currency", { region_id: ["reg_rest"] }, [UY, REST], undefined],
    ["a group in the only region", { region_id: ["reg_uy"], ...GROUP }, [UY], undefined],
    ["a region, while the regions aren't known", { region_id: ["reg_uy"] }, undefined, undefined],
  ])("reads a list as everybody's when it is for %s", (_who, rules, regions, amount) => {
    state.regions = regions
    state.store = STORE
    state.lists = [
      {
        id: "plist_uy",
        title: "Uruguay",
        type: "sale",
        status: "active",
        ends_at: null,
        rules,
      },
    ]
    state.listPrices = {
      plist_uy: [
        {
          amount: 5400,
          currency_code: "uyu",
          price_set: { variant: { id: "v1" } },
        },
      ],
    }
    const { result } = renderHook(() =>
      useProductPageFacts({ id: "prod_1" } as any, null)
    )
    expect(result.current.sales.get("v1")?.amount).toBe(amount)
  })

  it("leaves out an offer's price that starts at several units", () => {
    state.store = STORE
    state.lists = [
      {
        id: "plist_1",
        title: "Por mayor",
        type: "sale",
        status: "active",
        ends_at: null,
        rules: {},
      },
    ]
    state.listPrices = {
      plist_1: [
        {
          amount: 990,
          currency_code: "uyu",
          min_quantity: 1,
          price_set: { variant: { id: "v1" } },
        },
        {
          amount: 500,
          currency_code: "uyu",
          min_quantity: 10,
          price_set: { variant: { id: "v1" } },
        },
      ],
    }
    const { result } = renderHook(() =>
      useProductPageFacts({ id: "prod_1" } as any, null)
    )
    expect(result.current.sales.get("v1")?.amount).toBe(990)
    expect(state.offerFields[0].split(",")).toContain("min_quantity")
  })

  describe("the currency a product is read in", () => {
    const priced = (id: string, currency_code: string) => ({
      id,
      prices: [{ amount: 60, currency_code, rules: {} }],
    })
    const facts = (variants: unknown[]) => {
      state.store = {
        store: {
          supported_currencies: [
            { currency_code: "uyu", is_default: true },
            { currency_code: "usd", is_default: false },
          ],
        },
        isPending: false,
      }
      state.variants = variants
      return renderHook(() =>
        useProductPageFacts({ id: "prod_1" } as any, null)
      ).result.current
    }

    it("is the product's own when it has no price in the store's", () => {
      expect(facts([priced("v1", "usd")])).toMatchObject({
        currency: "usd",
        currencyDisplay: "code",
      })
    })

    // A price in euros in a store that doesn't sell in them is no price: the page has to say so.
    it("is the store's when any variant is priced in it, or none in one it sells in", () => {
      for (const variants of [
        [priced("v1", "eur")],
        [priced("v1", "usd"), priced("v2", "uyu")],
        [{ id: "v1", prices: [] }],
      ]) {
        const read = facts(variants)
        expect(read.currency).toBe("uyu")
        expect(read.currencyDisplay).toBeUndefined()
      }
    })
  })

  it("leaves out a running offer that only prices another product's variants", () => {
    state.store = STORE
    state.lists = [
      {
        id: "plist_1",
        title: "Black Week",
        type: "sale",
        status: "active",
        ends_at: null,
        rules: {},
      },
      {
        id: "plist_2",
        title: "Liquidación",
        type: "sale",
        status: "active",
        ends_at: null,
        rules: {},
      },
    ]
    state.listPrices = {
      plist_1: [
        {
          amount: 990,
          currency_code: "uyu",
          price_set: { variant: { id: "v1" } },
        },
        {
          amount: 100,
          currency_code: "uyu",
          price_set: { variant: { id: "v_other" } },
        },
      ],
      plist_2: [
        {
          amount: 50,
          currency_code: "uyu",
          price_set: { variant: { id: "v_other" } },
        },
      ],
    }
    const { result } = renderHook(() =>
      useProductPageFacts({ id: "prod_1" } as any, null)
    )
    expect([...result.current.sales.keys()]).toEqual(["v1"])
    expect(
      [...result.current.sales.values()].map((sale) => sale.offer)
    ).toEqual(["Black Week"])
  })
})

describe("where the store sells from", () => {
  const place = (id: string, channel: string) => ({
    id,
    name: id.toUpperCase(),
    sales_channels: [{ id: channel }],
  })
  const read = () =>
    renderHook(() => useProductPageFacts({ id: "prod_1" } as never, null))
      .result.current.sellsFrom

  it("is the places of its channel, its own first", () => {
    state.store = {
      store: {
        ...STORE.store,
        default_sales_channel_id: "sc_web",
        default_location_id: "shop",
      },
      isPending: false,
    }
    state.locations = [
      place("store", "sc_web"),
      place("fair", "sc_other"),
      place("shop", "sc_web"),
    ]
    expect(read()).toEqual([
      { id: "shop", name: "SHOP" },
      { id: "store", name: "STORE" },
    ])
  })

  it("is none for who may not read them", () => {
    expect(read()).toEqual([])
  })
})
