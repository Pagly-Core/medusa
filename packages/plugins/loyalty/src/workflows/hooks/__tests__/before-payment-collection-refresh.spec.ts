jest.mock("@medusajs/medusa/core-flows", () => ({
  refreshCartItemsWorkflow: {
    hooks: { beforeRefreshingPaymentCollection: jest.fn() },
  },
}))

const cancelRefresh = jest.fn()

jest.mock("../../carts/workflows/refresh-cart-gift-cards", () => ({
  refreshCartGiftCardsWorkflow: Object.assign(jest.fn(() => ({ cancel: cancelRefresh })), {
    run: jest.fn(async () => ({ result: [{ id: "cacl_1" }] })),
  }),
}))

import { refreshCartGiftCardsWorkflow } from "../../carts/workflows/refresh-cart-gift-cards"
import { cancelLoyaltyCreditLines, refreshLoyaltyCreditLines } from "../before-payment-collection-refresh"

const run = refreshCartGiftCardsWorkflow.run as unknown as jest.Mock

/** A step context whose query answers the cart given, or none. */
const contextWith = (cart: Record<string, unknown> | undefined) => {
  const graph = jest.fn(async () => ({ data: cart ? [cart] : [] }))
  return {
    graph,
    context: {
      container: { resolve: () => ({ graph }) },
      transactionId: "trx_refresh",
    },
  }
}

const refresh = (cart: Record<string, unknown> | undefined) => {
  const { graph, context } = contextWith(cart)
  return refreshLoyaltyCreditLines({ input: { cart_id: "cart_1" } }, context).then(
    (response) => ({ response, graph })
  )
}

describe("refreshing a cart's gift cards and saldo before its payment collection", () => {
  beforeEach(() => run.mockClear())

  it("skips the rebuild for a cart with no gift card and no credit line", async () => {
    const { response } = await refresh({ id: "cart_1", gift_cards: [], credit_lines: [] })

    expect(run).not.toHaveBeenCalled()
    // Nothing ran, so nothing is cancelled if the refresh fails later on.
    expect(response.compensateInput).toBeFalsy()
  })

  it("skips the rebuild when the only credit lines are not a gift card or saldo", async () => {
    await refresh({
      id: "cart_1",
      gift_cards: [],
      credit_lines: [{ id: "cacl_1", reference: "refund" }],
    })

    expect(run).not.toHaveBeenCalled()
  })

  it("rebuilds a cart that holds a gift card", async () => {
    const { response } = await refresh({
      id: "cart_1",
      gift_cards: [{ id: "gc_1" }],
      credit_lines: [{ id: "cacl_1", reference: "gift-card" }],
    })

    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ input: { cart_id: "cart_1" } })
    )
    // What the cart held before the rebuild, for the undo: its loyalty credit lines and linked cards.
    expect(response.compensateInput).toEqual({
      cart_id: "cart_1",
      credit_line_ids: ["cacl_1"],
      gift_card_ids: ["gc_1"],
    })
  })

  it("rebuilds a cart holding a gift card without a credit line, so a spent or expired one is dropped", async () => {
    await refresh({ id: "cart_1", gift_cards: [{ id: "gc_1" }], credit_lines: [] })

    expect(run).toHaveBeenCalledTimes(1)
  })

  it("rebuilds a cart paying with saldo", async () => {
    await refresh({
      id: "cart_1",
      gift_cards: [],
      credit_lines: [{ id: "cacl_1", reference: "store-credit" }],
    })

    expect(run).toHaveBeenCalledTimes(1)
  })

  it("rebuilds a gift card credit line whose card is no longer linked", async () => {
    await refresh({
      id: "cart_1",
      gift_cards: [],
      credit_lines: [{ id: "cacl_1", reference: "gift-card" }],
    })

    expect(run).toHaveBeenCalledTimes(1)
  })

  it("leaves a refresh with no cart id to the rebuild, without reading any cart", async () => {
    const { graph, context } = contextWith({ id: "cart_other", gift_cards: [], credit_lines: [] })

    await refreshLoyaltyCreditLines({ input: {} }, context)

    expect(graph).not.toHaveBeenCalled()
    expect(run).toHaveBeenCalledTimes(1)
  })

  it("leaves a cart it cannot read to the rebuild, which says it was not found", async () => {
    await refresh(undefined)

    expect(run).toHaveBeenCalledTimes(1)
  })
})

describe("undoing the rebuild when the payment collection's refresh fails after it", () => {
  /** The cart as the rebuild left it: new loyalty credit lines, and only the usable card linked. */
  const rebuiltContext = () => {
    const graph = jest.fn(async () => ({
      data: [
        {
          id: "cart_1",
          gift_cards: [{ id: "gc_2" }],
          credit_lines: [
            { id: "cacl_new", reference: "gift-card" },
            { id: "cacl_other", reference: "refund" },
          ],
        },
      ],
    }))
    const cart = {
      deleteCreditLines: jest.fn(async () => undefined),
      restoreCreditLines: jest.fn(async () => undefined),
    }
    const link = { dismiss: jest.fn(async () => undefined), create: jest.fn(async () => undefined) }
    const services: Record<string, unknown> = { query: { graph }, cart, link }
    return {
      cart,
      link,
      context: {
        container: { resolve: (key: string) => services[key] },
        transactionId: "trx_refresh",
      },
    }
  }

  beforeEach(() => cancelRefresh.mockClear())

  it("puts back the cart's loyalty credit lines and its cards as they were, never by cancelling the rebuild by id", async () => {
    const { cart, link, context } = rebuiltContext()

    await cancelLoyaltyCreditLines(
      { cart_id: "cart_1", credit_line_ids: ["cacl_1", "cacl_2"], gift_card_ids: ["gc_1", "gc_2"] },
      context
    )

    expect(cancelRefresh).not.toHaveBeenCalled()
    // The rebuild's lines go (only loyalty ones), the earlier ones come back.
    expect(cart.deleteCreditLines).toHaveBeenCalledWith(["cacl_new"])
    expect(cart.restoreCreditLines).toHaveBeenCalledWith(["cacl_1", "cacl_2"])
    // The card the rebuild unlinked is linked again; the one still linked is left.
    expect(link.create).toHaveBeenCalledWith([{ cart: { cart_id: "cart_1" }, loyalty: { gift_card_id: "gc_1" } }])
    expect(link.dismiss).not.toHaveBeenCalled()
  })

  it("undoes nothing for a rebuild that was skipped", async () => {
    const { cart, link, context } = rebuiltContext()

    await cancelLoyaltyCreditLines(null, context)

    expect(cart.deleteCreditLines).not.toHaveBeenCalled()
    expect(cart.restoreCreditLines).not.toHaveBeenCalled()
    expect(link.create).not.toHaveBeenCalled()
    expect(cancelRefresh).not.toHaveBeenCalled()
  })
})
