import {
  AddItemAdjustmentAction,
  AddShippingMethodAdjustment,
  BigNumberInput,
  ComputeActionContext,
  ComputeActionItemLine,
  ComputeActions,
  OrderDTO,
  OrderPreviewDTO,
} from "@medusajs/framework/types"
import {
  ComputedActions,
  MathBN,
  Modules,
  PromotionType,
} from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

/*
 * Pagly: a change on a placed order with a discount whose promotion has stopped
 * since: switched off, deleted, or its campaign is over, by its dates or its
 * budget. What was bought keeps every discount it was paid with, so the order
 * comes to the same until something changes in it. Then the ones that stopped
 * follow the units bought, and the ones still on change by what the promotions
 * give the order more, or less, for the change. Upstream took the ones that
 * stopped off what the customer had already paid.
 *
 * An offer's promotion, a pack's too, counts as one that stopped. Only a cart
 * says which offer each line is on, so on an order it gives nothing, also while
 * it is on: what was bought keeps its discount, and what is added gets none.
 */

/** The order's fields the change is compared with, at its current version. */
export const fieldsOfBoughtLines = [
  "id",
  "items.id",
  "items.quantity",
  "items.subtotal",
  "items.original_total",
  "items.adjustments.*",
  "shipping_methods.id",
  "shipping_methods.adjustments.*",
]

type Adjustment = {
  code?: string | null
  promotion_id?: string | null
  description?: string | null
  is_tax_inclusive?: boolean
  amount: BigNumberInput
}
type BoughtOrder = Pick<OrderDTO, "items" | "shipping_methods">
type PreviewedOrder = Pick<OrderPreviewDTO, "items" | "shipping_methods">

const adjustmentsOf = (line?: { adjustments?: unknown }) =>
  (line?.adjustments ?? []) as Adjustment[]

const discountsOf = (order: BoughtOrder) =>
  [...(order.items ?? []), ...(order.shipping_methods ?? [])].flatMap(
    adjustmentsOf
  )

/** A line at one point of the change, with the price of all its units. */
type Line = {
  quantity: BigNumberInput
  subtotal: BigNumberInput
  original_total: BigNumberInput
}
/** With the discounts that stopped, for the units bought that are on it. */
type LineWithStopped = Line & { stopped: Adjustment[] }

/** The most an amount can be off by when a division rounds it. */
const ROUNDING = 1e-9

const multiply = (adjustments: Adjustment[], by: BigNumberInput) =>
  adjustments.map((adjustment) => ({
    ...adjustment,
    amount: MathBN.mult(adjustment.amount, by),
  }))

/** The part of its price that the adjustments take off a line. */
const shareOfPrice = (line: Line, adjustments: Adjustment[]) =>
  MathBN.sum(
    0,
    ...adjustments.map(({ amount, is_tax_inclusive }) => {
      const price = is_tax_inclusive ? line.original_total : line.subtotal
      return MathBN.gt(price, 0) ? MathBN.div(amount, price) : 0
    })
  )

/** What of a line's price the ones that stopped leave, from 0 to 1. */
const leftOf = (line: LineWithStopped) => {
  const left = MathBN.sub(1, shareOfPrice(line, line.stopped))
  return MathBN.gt(left, ROUNDING) ? left : MathBN.convert(0)
}

/** The adjustments, none of them taking more off the line than this part. */
const capTo = (line: Line, adjustments: Adjustment[], part: BigNumberInput) => {
  const share = shareOfPrice(line, adjustments)
  return MathBN.gt(share, MathBN.add(part, ROUNDING))
    ? multiply(adjustments, MathBN.div(part, share))
    : adjustments
}

/**
 * Each line of the order as it was bought, with only the units bought that the
 * change leaves, at their new price, and as the change leaves it.
 */
function readLines(
  order: BoughtOrder,
  previewedOrder: PreviewedOrder,
  isStopped: (adjustment: Adjustment) => boolean
) {
  const boughtItems = new Map((order.items ?? []).map((i) => [i.id, i]))

  return previewedOrder.items.map((item) => {
    const returned = MathBN.add(
      item.detail?.return_received_quantity ?? 0,
      item.detail?.return_dismissed_quantity ?? 0
    )
    /** Totals leave out the units returned, and adjustments don't. */
    const priced = (
      line: {
        quantity: BigNumberInput
        subtotal?: BigNumberInput
        original_total?: BigNumberInput
      },
      quantity: BigNumberInput
    ): Line => {
      const current = MathBN.sub(line.quantity, returned)
      const by = MathBN.gt(current, 0) ? MathBN.div(quantity, current) : 0
      return {
        quantity,
        subtotal: MathBN.mult(line.subtotal ?? 0, by),
        original_total: MathBN.mult(line.original_total ?? 0, by),
      }
    }

    const after = priced(item, item.quantity)
    const bought = boughtItems.get(item.id)
    if (!bought || MathBN.lte(bought.quantity, 0)) {
      return { id: item.id, added: true, after: { ...after, stopped: [] } }
    }

    const quantity = MathBN.min(item.quantity, bought.quantity)
    const isFree =
      MathBN.gt(item.quantity, returned) && MathBN.lte(after.subtotal, 0)
    const share = isFree ? 0 : MathBN.div(quantity, bought.quantity)
    const kept = priced(item, quantity)
    const discounts = adjustmentsOf(bought)
    const stopped = discounts.filter(isStopped)
    // The change may lower the line's price: a unit never has more off than that.
    const keptStopped = capTo(kept, multiply(stopped, share), 1)

    return {
      id: item.id,
      added: MathBN.gt(item.quantity, bought.quantity),
      before: { ...priced(bought, bought.quantity), stopped },
      kept: { ...kept, stopped: keptStopped },
      after: { ...after, stopped: keptStopped },
      share,
      stillOn: discounts.filter((a) => !isStopped(a)),
    }
  })
}

/** What each promotion gives each line, by the actions. */
function amountsOf(actions: ComputeActions[]) {
  const amounts = new Map<string, AddItemAdjustmentAction>()
  for (const action of actions) {
    if (action.action === ComputedActions.ADD_ITEM_ADJUSTMENT) {
      const given = action as AddItemAdjustmentAction
      amounts.set(`${given.item_id} ${given.code}`, given)
    }
  }
  return (item_id: string, code: string) => amounts.get(`${item_id} ${code}`)
}

export type CarryDiscountsInput = {
  order: BoughtOrder
  previewedOrder: PreviewedOrder
  computeActionContext: ComputeActionContext
  isStopped: (adjustment: Adjustment) => boolean
  /** The promotions still on that work on the order. */
  promotions: { id: string; code?: string }[]
  /** The codes among them that the order was bought with. */
  codes: string[]
  /** What those promotions give an order. */
  compute: (context: ComputeActionContext) => Promise<ComputeActions[]>
}

/** The discounts of an order with one that stopped, as a change leaves it. */
export async function carryDiscounts({
  order,
  previewedOrder,
  computeActionContext,
  isStopped,
  promotions,
  codes,
  compute,
}: CarryDiscountsInput) {
  const lines = readLines(order, previewedOrder, isStopped)
  const contextItems = new Map(
    (computeActionContext.items ?? []).map((item) => [item.id, item])
  )
  const boughtDeliveries = new Map(
    (order.shipping_methods ?? []).map((m) => [m.id, m])
  )

  /** The promotions work on what the discounts that stopped leave of a price. */
  const computeAt = async (point: "before" | "kept" | "after") => {
    const items = lines.flatMap((line) => {
      const at: LineWithStopped | undefined = line[point]
      if (!at) {
        return []
      }
      const left = leftOf(at)
      return {
        ...contextItems.get(line.id)!,
        quantity: MathBN.convert(at.quantity).toNumber(),
        subtotal: MathBN.mult(at.subtotal, left).toNumber(),
        original_total: MathBN.mult(at.original_total, left).toNumber(),
      } as ComputeActionItemLine
    })
    return await compute({
      ...computeActionContext,
      items,
      shipping_methods: computeActionContext.shipping_methods?.filter(
        ({ id }) => point === "after" || boughtDeliveries.has(id)
      ),
    })
  }

  const actions = await computeAt("after")
  const before = amountsOf(await computeAt("before"))
  const kept = amountsOf(await computeAt("kept"))
  const after = amountsOf(actions)

  /** What is kept of the discounts still on that a line was bought with. */
  const keepStillOn = (line: (typeof lines)[number]) =>
    line.stillOn
      ? capTo(
          line.kept,
          line.stillOn.map((adjustment) => {
            const was = before(line.id, adjustment.code!)?.amount
            const is = kept(line.id, adjustment.code!)?.amount ?? 0
            // One that wouldn't work on it today still follows its units.
            const by = was ? MathBN.div(is, was) : line.share
            return { ...adjustment, amount: MathBN.mult(adjustment.amount, by) }
          }),
          leftOf(line.kept)
        )
      : []

  const items = lines.flatMap((line) => {
    const stillOn = new Map<string, Adjustment>()
    const add = (adjustment: Adjustment) => {
      const { promotion_id, code, is_tax_inclusive } = adjustment
      const key = JSON.stringify([promotion_id ?? code, !!is_tax_inclusive])
      const same = stillOn.get(key)
      stillOn.set(key, {
        ...adjustment,
        ...same,
        amount: MathBN.add(same?.amount ?? 0, adjustment.amount),
      })
    }

    keepStillOn(line).forEach(add)
    for (const { id, code } of promotions) {
      const is = after(line.id, code!)
      const was = kept(line.id, code!)
      // One the order wasn't bought with gives nothing to what was bought.
      if (line.added || codes.includes(code!)) {
        add({
          code,
          promotion_id: id,
          is_tax_inclusive: (is ?? was)?.is_tax_inclusive,
          amount: MathBN.sub(is?.amount ?? 0, was?.amount ?? 0),
        })
      }
    }

    const adjustments = [
      ...line.after.stopped,
      ...capTo(
        line.after,
        [...stillOn.values()].filter(({ amount }) => MathBN.gt(amount, 0)),
        leftOf(line.after)
      ),
    ]
    return adjustments
      .filter(({ amount }) => MathBN.gt(amount, ROUNDING))
      .map(({ code, promotion_id, description, is_tax_inclusive, amount }) => ({
        item_id: line.id,
        code,
        promotion_id,
        description,
        is_tax_inclusive,
        amount: MathBN.convert(amount).toNumber(),
      }))
  })

  const deliveries = previewedOrder.shipping_methods.flatMap(({ id }) =>
    adjustmentsOf(boughtDeliveries.get(id)).map(
      ({ code, promotion_id, description, amount }) => ({
        shipping_method_id: id,
        code,
        promotion_id,
        description,
        amount: MathBN.convert(amount).toNumber(),
      })
    )
  )
  const addedDeliveries = actions
    .filter(
      ({ action }) => action === ComputedActions.ADD_SHIPPING_METHOD_ADJUSTMENT
    )
    .map((action) => action as AddShippingMethodAdjustment)
    .filter(({ shipping_method_id: id }) => !boughtDeliveries.has(id))
    .map(({ shipping_method_id, code, amount }) => ({
      shipping_method_id,
      code,
      promotion_id: promotions.find((p) => p.code === code)?.id,
      description: undefined,
      amount: MathBN.convert(amount).toNumber(),
    }))

  return { items, shipping_methods: [...deliveries, ...addedDeliveries] }
}

/**
 * The codes still on whose campaign has no budget for what was bought: the
 * actions don't give a bought line the discount of theirs that it has.
 */
export function findCodesOutOfBudget(
  order: BoughtOrder,
  previewedOrder: PreviewedOrder,
  actions: ComputeActions[]
): Set<string> {
  const given = new Set(
    actions.flatMap((action) =>
      action.action === ComputedActions.ADD_ITEM_ADJUSTMENT
        ? `${(action as AddItemAdjustmentAction).item_id} ${action.code}`
        : action.action === ComputedActions.ADD_SHIPPING_METHOD_ADJUSTMENT
        ? `${(action as AddShippingMethodAdjustment).shipping_method_id} ${
            action.code
          }`
        : []
    )
  )
  const onOrder = new Set([
    ...previewedOrder.items
      .filter(({ quantity }) => MathBN.gt(quantity, 0))
      .map(({ id }) => id),
    ...previewedOrder.shipping_methods.map(({ id }) => id),
  ])
  const lines = [
    ...(order.items ?? []),
    ...(order.shipping_methods ?? []),
  ].filter(({ id }) => onOrder.has(id))

  return new Set(
    actions
      .filter(
        ({ action }) => action === ComputedActions.CAMPAIGN_BUDGET_EXCEEDED
      )
      .map(({ code }) => code)
      .filter((code) =>
        lines.some(
          (line) =>
            adjustmentsOf(line).some((a) => a.code === code) &&
            !given.has(`${line.id} ${code}`)
        )
      )
  )
}

export type FindStoppedPromotionsStepInput = {
  /** The order before the change, with `fieldsOfBoughtLines`. */
  order: OrderDTO
  previewedOrder: OrderPreviewDTO
  /** The order's promotions: one deleted since is null. */
  promotions: ({ id: string } | null)[]
  /** What the promotions still on come to on the order the change leaves. */
  actions: ComputeActions[]
}

/**
 * This step finds the promotions of an order that stopped since: the ones
 * switched off, deleted or whose campaign is over, by its dates or its budget,
 * and the offers, which only work on a cart. It returns their IDs.
 */
export const findStoppedPromotionsStep = createStep(
  "find-stopped-promotions",
  async (
    {
      order,
      previewedOrder,
      promotions,
      actions,
    }: FindStoppedPromotionsStepInput,
    { container }
  ) => {
    const ids = [
      ...new Set([
        ...promotions.flatMap((p) => p?.id ?? []),
        ...discountsOf(order).flatMap((a) => a.promotion_id ?? []),
      ]),
    ]
    const active = ids.length
      ? await container
          .resolve(Modules.PROMOTION)
          .listActivePromotions(
            { id: ids },
            { select: ["id", "code", "type"], take: null }
          )
      : []
    const outOfBudget = findCodesOutOfBudget(order, previewedOrder, actions)
    const stillOn = new Set(
      active
        .filter(
          ({ code, type }) =>
            type !== PromotionType.OFFER && !outOfBudget.has(code!)
        )
        .map(({ id }) => id)
    )

    return new StepResponse(ids.filter((id) => !stillOn.has(id)))
  }
)

export type KeepStoppedDiscountsStepInput = {
  /** The order before the change, with `fieldsOfBoughtLines`. */
  order: OrderDTO
  previewedOrder: OrderPreviewDTO
  computeActionContext: ComputeActionContext
  /** What the `setPromotionContext` hook adds to it. */
  additional_promotion_context?: Record<string, unknown>
  /** The codes of the order's promotions. */
  codes: string[]
  /** What the promotions still on come to on the order the change leaves. */
  actions: ComputeActions[]
  /** The IDs of the promotions that stopped, by `findStoppedPromotionsStep`. */
  stoppedPromotionIds: string[]
}

/**
 * This step prepares the discounts of an order with one whose promotion has
 * stopped since, as a change leaves it. It returns none for any other order.
 */
export const keepStoppedDiscountsStep = createStep(
  "keep-stopped-discounts",
  async (
    {
      order,
      previewedOrder,
      computeActionContext,
      additional_promotion_context,
      codes,
      actions,
      stoppedPromotionIds,
    }: KeepStoppedDiscountsStepInput,
    { container }
  ) => {
    const stopped = new Set(stoppedPromotionIds)
    const isStopped = ({ promotion_id }: Adjustment) =>
      !!promotion_id && stopped.has(promotion_id)

    if (!discountsOf(order).some(isStopped)) {
      return new StepResponse(null)
    }

    const promotionService = container.resolve(Modules.PROMOTION)
    // The store's automatic ones that work on the order are in the actions.
    const allCodes = [
      ...new Set([
        ...codes,
        ...actions
          .filter(
            ({ action }) =>
              action !== ComputedActions.REMOVE_ITEM_ADJUSTMENT &&
              action !== ComputedActions.REMOVE_SHIPPING_METHOD_ADJUSTMENT
          )
          .map(({ code }) => code),
      ]),
    ]
    const promotions = (
      allCodes.length
        ? await promotionService.listActivePromotions(
            { code: allCodes },
            { select: ["id", "code"], take: null }
          )
        : []
    ).filter(({ id }) => !stopped.has(id))
    const codesStillOn = promotions.map(({ code }) => code!)

    return new StepResponse(
      await carryDiscounts({
        order,
        previewedOrder,
        computeActionContext,
        isStopped,
        promotions,
        codes,
        compute: ({ items, shipping_methods, ...context }) =>
          promotionService.computeActions(
            codesStillOn,
            {
              ...context,
              ...additional_promotion_context,
              items,
              shipping_methods,
            },
            { skip_usage_limit_checks: true, prevent_auto_promotions: true }
          ),
      })
    )
  }
)
