import {
  BigNumberInput,
  CampaignBudgetUsageDTO,
  InferEntityType,
  PromotionTypes,
} from "@medusajs/framework/types"
import {
  ApplicationMethodAllocation,
  ApplicationMethodTargetType,
  ApplicationMethodType,
  canPromotionsCombine,
  ComputedActions,
  MathBN,
  pickBestCombination,
  PromotionCombination,
  PromotionType,
} from "@medusajs/framework/utils"
import { Promotion } from "@models"
import { EligibleItem, getComputedActionsForBuyGet } from "./buy-get"
import { getComputedActionsForItems } from "./line-items"
import { promotionValueOn } from "./offer-percentage"
import { getComputedActionsForShippingMethods } from "./shipping-methods"
import { computeActionForBudgetExceeded } from "./usage"

// Pagly: works out the promotions a cart qualifies for. Two that don't combine
// (see `canPromotionsCombine`) never discount the same line: it gets the set
// that takes the most off, and each promotion counts on the lines it won.

export type EligiblePromotion = {
  promotion: InferEntityType<typeof Promotion>
  combination: PromotionCombination
  attributeUsage?: CampaignBudgetUsageDTO
}

/** What the promotions computed so far took off, which the next ones read. */
type ComputeState = {
  appliedValues: Map<string, number>
  buyItems: Map<string, EligibleItem[]>
  targetItems: Map<string, EligibleItem[]>
  budgetAllottedAmounts: Map<string, BigNumberInput>
}

const newState = (): ComputeState => ({
  appliedValues: new Map(),
  buyItems: new Map(),
  targetItems: new Map(),
  budgetAllottedAmounts: new Map(),
})

const restore = <T>(map: Map<string, T>, snapshot: Map<string, T>) => {
  map.clear()
  snapshot.forEach((value, key) => map.set(key, value))
}

const isBudgetExceeded = (actions: PromotionTypes.ComputeActions[]) =>
  actions.some(
    ({ action }) => action === ComputedActions.CAMPAIGN_BUDGET_EXCEEDED
  )

/** The line an adjustment is for, null for any other action. */
const adjustedLine = (action: PromotionTypes.ComputeActions) =>
  action.action === ComputedActions.ADD_ITEM_ADJUSTMENT
    ? (action as PromotionTypes.AddItemAdjustmentAction).item_id
    : action.action === ComputedActions.ADD_SHIPPING_METHOD_ADJUSTMENT
      ? (action as PromotionTypes.AddShippingMethodAdjustment)
          .shipping_method_id
      : null

export function computeCombinedActions(
  eligible: EligiblePromotion[],
  context: PromotionTypes.ComputeActionContext
): Map<string, PromotionTypes.ComputeActions[]> {
  const allCombine = eligible.every((a, i) =>
    eligible
      .slice(i + 1)
      .every((b) => canPromotionsCombine(a.combination, b.combination))
  )

  if (allCombine) {
    const state = newState()
    return new Map(
      eligible.map((entry) => [
        entry.promotion.code!,
        computePromotion(entry, context, state),
      ])
    )
  }

  const discountOf = discountsOf(context)

  return improve(eligible, context, discountOf).actions
}

/** A line, and the promotion it is about. */
type PromotionLine = { code: string; line: string }

/**
 * The lines a promotion no longer competes for, by code, and why: it lost the
 * line to a bigger discount, or won it and gave nothing on it.
 */
type BarredLines = Map<string, Map<string, "lost" | "empty">>

/** Lines shared out, with what each promotion comes to on the ones it won. */
type Settled = {
  actions: Map<string, PromotionTypes.ComputeActions[]>
  refused: Map<string, PromotionTypes.ComputeActions[]>
  barred: BarredLines
  wonLines: Map<string, Set<string>>
  /** What each line has off. */
  applied: Map<string, BigNumberInput>
}

const withBar = (
  barred: BarredLines,
  { code, line }: PromotionLine,
  why?: "lost" | "empty"
): BarredLines => {
  const lines = new Map(barred.get(code))
  if (why) {
    lines.set(line, why)
  } else {
    lines.delete(line)
  }
  return new Map(barred).set(code, lines)
}

/** Bars a line to the promotion that won it, and opens it to the ones that lost it. */
const giveUp = (
  barred: BarredLines,
  { code, line }: PromotionLine,
  why: "lost" | "empty"
): BarredLines => {
  const reopened = [...barred]
    .filter(([, lines]) => lines.get(line) === "lost")
    .reduce((all, [other]) => withBar(all, { code: other, line }), barred)
  return withBar(reopened, { code, line }, why)
}

/**
 * Shares the lines out again each time a promotion turns out not to count
 * somewhere: a line it lost, or gives nothing on, sends it to its next one,
 * and over its budget it leaves every line to the others. What a promotion
 * gives, and its budget, are only judged once the lines are settled. A line
 * whose winner gives nothing on it goes back to the ones that lost it: that
 * happens once for each promotion and line, and any other round takes a line
 * or a promotion away, so it ends.
 */
function settle(
  eligible: EligiblePromotion[],
  context: PromotionTypes.ComputeActionContext,
  discountOf: DiscountOf,
  start?: Pick<Settled, "refused" | "barred">
): Settled {
  const refused = new Map(start?.refused)
  let barred: BarredLines = new Map(start?.barred)

  for (;;) {
    const competing = eligible.filter(
      ({ promotion }) => !refused.has(promotion.code!)
    )
    const discounts = new Map(
      competing.map((entry) => [
        entry.promotion.code!,
        discountOf(entry, barred.get(entry.promotion.code!)),
      ])
    )
    const wonLines = shareOutLines(competing, discounts, context)

    // One line of each at a time: the units it frees may win another it lost.
    const lost = competing.flatMap(({ promotion }) => {
      const code = promotion.code!
      const line = [...discounts.get(code)!.keys()].find(
        (id) => !wonLines.get(code)?.has(id)
      )
      return line && picksItsUnits(promotion) ? [{ code, line }] : []
    })
    if (lost.length) {
      lost.forEach((line) => (barred = withBar(barred, line, "lost")))
      continue
    }

    const round = computeRound(competing, wonLines, discounts, barred, context)

    if (round.empty.length) {
      for (const { code, line } of round.empty) {
        barred = giveUp(barred, { code, line }, "empty")
      }
      continue
    }
    if (round.exceeded) {
      refused.set(round.exceeded.code, round.exceeded.actions)
      barred = new Map()
      continue
    }

    return {
      actions: new Map([...refused, ...round.actions]),
      refused,
      barred,
      wonLines,
      applied: round.applied,
    }
  }
}

/** Tries at a better share are few: a cart waits for them. */
const MAX_TRIES = 20

/**
 * Settling takes lines away from a promotion one by one, with what it knew by
 * then: its units may free up later, and it may give less than it was weighed
 * with when a buy X get Y uses some. So each line that would now go to another
 * promotion is shared out again, and what takes more off the items stays. A
 * delivery discount never decides it.
 */
function improve(
  eligible: EligiblePromotion[],
  context: PromotionTypes.ComputeActionContext,
  discountOf: DiscountOf
): Settled {
  const itemsTotal = ({ applied }: Settled) =>
    MathBN.sum(...(context.items ?? []).map(({ id }) => applied.get(id) ?? 0))

  let best = settle(eligible, context, discountOf)
  let triesLeft = MAX_TRIES

  for (;;) {
    const start = best
    const others = otherShares(start, eligible, context, discountOf).slice(
      0,
      triesLeft
    )
    triesLeft -= others.length

    for (const barred of others) {
      const other = settle(eligible, context, discountOf, { ...start, barred })
      if (MathBN.gt(MathBN.sub(itemsTotal(other), itemsTotal(best)), 0.01)) {
        best = other
      }
    }
    if (best === start) {
      return best
    }
  }
}

/** The shares to try after a settled one: a line each, for another promotion. */
function otherShares(
  { barred, refused, wonLines, applied }: Settled,
  eligible: EligiblePromotion[],
  context: PromotionTypes.ComputeActionContext,
  discountOf: DiscountOf
): BarredLines[] {
  const competing = eligible.filter(
    ({ promotion }) => !refused.has(promotion.code!)
  )
  const amounts = lineAmounts(context)

  /** The most a line could have off, `except` one promotion, with `open` to it. */
  const mostOff = (line: string, open: string[], except?: string) =>
    pickBestCombination(
      competing.flatMap((entry) => {
        const code = entry.promotion.code!
        const lines = open.includes(code)
          ? withBar(barred, { code, line }).get(code)
          : barred.get(code)
        const discount =
          code !== except && discountOf(entry, lines).get(line)
        return discount
          ? [{ value: code, combination: entry.combination, discount }]
          : []
      }),
      amounts.get(line)!
    ).discount

  const shares: { gain: number; key: string; barred: BarredLines }[] = []
  const share = (line: string, code: string, most: BigNumberInput) => ({
    gain: MathBN.sub(most, applied.get(line) ?? 0).toNumber(),
    key: `${line} ${code}`,
  })

  for (const { promotion } of competing) {
    const code = promotion.code!

    // It won the line, but the others alone take as much off it. Its units may
    // be worth more elsewhere.
    const won = picksItsUnits(promotion) ? wonLines.get(code) : undefined
    for (const line of won ?? []) {
      const lostBy = [...barred.keys()].filter(
        (other) => barred.get(other)!.get(line) === "lost"
      )
      const other = share(line, code, mostOff(line, lostBy, code))
      if (other.gain >= -0.01) {
        shares.push({ ...other, barred: giveUp(barred, { code, line }, "lost") })
      }
    }
    // It has no part in the line, and would win it now.
    for (const line of barred.get(code)?.keys() ?? []) {
      const other = share(line, code, mostOff(line, [code]))
      if (other.gain > 0.01) {
        shares.push({ ...other, barred: withBar(barred, { code, line }) })
      }
    }
  }

  // The tries are few: the most to gain first, and the same ones whatever
  // order the cart's lines come in.
  return shares
    .sort((a, b) => b.gain - a.gain || (a.key < b.key ? -1 : 1))
    .map(({ barred }) => barred)
}

/** Works out what each promotion gives on the lines it won. */
function computeRound(
  competing: EligiblePromotion[],
  wonLines: Map<string, Set<string>>,
  discounts: Map<string, Map<string, LineDiscount>>,
  barred: BarredLines,
  context: PromotionTypes.ComputeActionContext
): Pick<Settled, "actions" | "applied"> & {
  empty: PromotionLine[]
  exceeded?: { code: string; actions: PromotionTypes.ComputeActions[] }
} {
  const actions = new Map<string, PromotionTypes.ComputeActions[]>()
  const state = newState()
  const empty: PromotionLine[] = []
  let exceeded:
    { code: string; actions: PromotionTypes.ComputeActions[] } | undefined

  for (const entry of competing) {
    const code = entry.promotion.code!
    const won = wonLines.get(code)

    if (!won) {
      if (discounts.get(code)!.size || barred.has(code)) {
        actions.set(code, [
          { action: ComputedActions.PROMOTION_NOT_COMBINED, code },
        ])
      }
      continue
    }

    const given = computePromotion(entry, context, state, won)
    if (isBudgetExceeded(given)) {
      exceeded ??= { code, actions: given }
      continue
    }

    const discounted = new Set(given.map(adjustedLine))
    for (const line of won) {
      if (!discounted.has(line)) {
        empty.push({ code, line })
      }
    }
    actions.set(code, given)
  }

  return { actions, applied: state.appliedValues, empty, exceeded }
}

/**
 * Whether a promotion discounts a number of units it picks among the lines,
 * so one it loses frees them for another line.
 */
const picksItsUnits = (promotion: InferEntityType<typeof Promotion>) =>
  promotion.type === PromotionType.BUYGET ||
  promotion.application_method?.allocation === ApplicationMethodAllocation.ONCE

type LineDiscount = (remaining: BigNumberInput) => BigNumberInput

type DiscountOf = (
  entry: EligiblePromotion,
  barred?: Map<string, unknown>
) => Map<string, LineDiscount>

/** `discountsAlone`, worked out once for each promotion and set of barred lines. */
const discountsOf = (
  context: PromotionTypes.ComputeActionContext
): DiscountOf => {
  const known = new Map<string, Map<string, LineDiscount>>()

  return (entry, barred) => {
    const key = JSON.stringify([
      entry.promotion.code,
      ...[...(barred?.keys() ?? [])].sort(),
    ])
    const discounts =
      known.get(key) ?? discountsAlone(entry, context, barred)
    known.set(key, discounts)
    return discounts
  }
}

/** What a promotion would take off each line if it were the only one, `barred` lines aside. */
function discountsAlone(
  { promotion }: EligiblePromotion,
  context: PromotionTypes.ComputeActionContext,
  barred?: Map<string, unknown>
): Map<string, LineDiscount> {
  const state = newState()
  const amounts = lineAmounts(context)
  const open = (id: string) => !barred?.has(id)
  computePromotion(
    {
      promotion: withoutCampaign(promotion),
      combination: { kind: "code", combines_with: [] },
    },
    context,
    state,
    barred && picksItsUnits(promotion)
      ? new Set([...amounts.keys()].filter(open))
      : undefined
  )

  const isPercentage =
    promotion.type !== PromotionType.BUYGET &&
    promotion.application_method?.type === ApplicationMethodType.PERCENTAGE
  const lines = new Map((context.items ?? []).map((line) => [line.id, line]))
  const percentageOn = (id: string) =>
    promotionValueOn(
      promotion,
      lines.get(id) ?? {},
      promotion.application_method!.value!
    )

  return new Map(
    [...state.appliedValues]
      .filter(([id, value]) => open(id) && MathBN.gt(value, 0))
      .map(([id, value]) => [
        id,
        (remaining) =>
          MathBN.min(
            value,
            isPercentage
              ? MathBN.mult(
                  remaining,
                  MathBN.div(percentageOn(id), 100)
                )
              : remaining
          ),
      ])
  )
}

const lineAmounts = (context: PromotionTypes.ComputeActionContext) =>
  new Map<string, BigNumberInput>(
    [...(context.items ?? []), ...(context.shipping_methods ?? [])].map(
      (line) => [line.id, line.subtotal]
    )
  )

/**
 * The lines each promotion discounts, by code. Items first: a delivery only
 * takes a discount that combines with every one the items got, so a product
 * discount is never given up for the shipping.
 */
function shareOutLines(
  competing: EligiblePromotion[],
  discounts: Map<string, Map<string, LineDiscount>>,
  context: PromotionTypes.ComputeActionContext
): Map<string, Set<string>> {
  const won = new Map<string, Set<string>>()

  const shareOut = (
    lines: { id: string; subtotal: BigNumberInput }[] | undefined,
    competing: EligiblePromotion[]
  ) => {
    for (const { id, subtotal } of lines ?? []) {
      const candidates = competing.flatMap(({ promotion, combination }) => {
        const discount = discounts.get(promotion.code!)!.get(id)
        return discount
          ? [{ value: promotion.code!, combination, discount }]
          : []
      })

      for (const code of pickBestCombination(candidates, subtotal).values) {
        won.set(code, (won.get(code) ?? new Set()).add(id))
      }
    }
  }

  shareOut(context.items, competing)
  const onItems = competing.filter(({ promotion }) => won.has(promotion.code!))
  shareOut(
    context.shipping_methods,
    competing.filter(({ combination }) =>
      onItems.every((other) =>
        canPromotionsCombine(combination, other.combination)
      )
    )
  )

  return won
}

/**
 * One promotion's actions after the ones already in `state`, on the lines in
 * `onlyLines` when given. A promotion over its budget comes to that one action
 * and leaves `state` as it was.
 */
function computePromotion(
  { promotion, attributeUsage }: EligiblePromotion,
  context: PromotionTypes.ComputeActionContext,
  state: ComputeState,
  onlyLines?: Set<string>
): PromotionTypes.ComputeActions[] {
  const appliedBefore = new Map(state.appliedValues)
  const allottedBefore = new Map(state.budgetAllottedAmounts)
  let actions: PromotionTypes.ComputeActions[] = []

  if (promotion.type === PromotionType.BUYGET) {
    actions = getComputedActionsForBuyGet(
      promotion,
      context[ApplicationMethodTargetType.ITEMS]!,
      state.appliedValues,
      state.buyItems,
      state.targetItems,
      attributeUsage,
      state.budgetAllottedAmounts,
      onlyLines
    )
  } else {
    const inPlay = <T extends { id: string }>(lines?: T[]) =>
      onlyLines ? lines?.filter(({ id }) => onlyLines.has(id)) : lines
    actions =
      promotion.application_method!.target_type ===
      ApplicationMethodTargetType.SHIPPING_METHODS
        ? getComputedActionsForShippingMethods(
            promotion,
            inPlay(context[ApplicationMethodTargetType.SHIPPING_METHODS]),
            state.appliedValues,
            attributeUsage,
            state.budgetAllottedAmounts
          )
        : computeItemPromotion(
            promotion,
            inPlay(context[ApplicationMethodTargetType.ITEMS]),
            context.currency_code as string,
            state,
            attributeUsage
          )
  }

  if (!isBudgetExceeded(actions)) {
    return actions
  }

  // The helpers already recorded the adjustments that fit, so undo them
  // before the next promotion reads these maps.
  restore(state.appliedValues, appliedBefore)
  restore(state.budgetAllottedAmounts, allottedBefore)
  state.buyItems.delete(promotion.code!)
  state.targetItems.delete(promotion.code!)

  return [
    {
      action: ComputedActions.CAMPAIGN_BUDGET_EXCEEDED,
      code: promotion.code!,
    },
  ]
}

/**
 * A promotion on the items or the order: a standard one, an offer's (quantity
 * breaks, bundles) or a bank's, whose code checkout added.
 */
function computeItemPromotion(
  promotion: InferEntityType<typeof Promotion>,
  items: PromotionTypes.ComputeActionItemLine[] | undefined,
  currencyCode: string,
  state: ComputeState,
  attributeUsage?: CampaignBudgetUsageDTO
): PromotionTypes.ComputeActions[] {
  // A bank promotion's per-purchase cap lives in metadata. A cart in another
  // currency gets no bank discount.
  const isBank = promotion.type === PromotionType.BANK
  const bankCap = isBank ? readBankCap(promotion.metadata) : null
  if (bankCap && bankCap.currency_code !== currencyCode) {
    return []
  }

  // A bank discount is worked out on the prices the shopper sees, tax
  // included: the cap and the percentage are what the store announces.
  const toCompute = isBank ? onPricesWithTax(promotion) : promotion

  // A capped bank promotion gives out only its capped amount, so its
  // adjustments are computed without the budget check, capped, and then
  // checked against the budget once, as a whole.
  const actions = getComputedActionsForItems(
    bankCap ? withoutCampaign(toCompute) : toCompute,
    items,
    state.appliedValues,
    promotion.application_method!.target_type ===
      ApplicationMethodTargetType.ORDER
      ? ApplicationMethodAllocation.ACROSS
      : undefined,
    bankCap ? undefined : attributeUsage,
    bankCap ? undefined : state.budgetAllottedAmounts
  )

  if (!bankCap) {
    return actions
  }

  capItemActions(actions, bankCap.max_amount, items ?? [], state.appliedValues)

  const cappedTotal = actions.reduce(
    (sum, action) =>
      action.action === ComputedActions.ADD_ITEM_ADJUSTMENT
        ? MathBN.add(sum, action.amount)
        : sum,
    MathBN.convert(0)
  )
  const exceeded = MathBN.gt(cappedTotal, 0)
    ? computeActionForBudgetExceeded(
        promotion,
        cappedTotal,
        attributeUsage,
        state.budgetAllottedAmounts
      )
    : undefined

  return exceeded ? [...actions, exceeded] : actions
}

// Pagly: @pagly/storefront writes bank_max_amount and bank_currency_code on bank promotions that have a cap.
function readBankCap(
  metadata: unknown
): { max_amount: number; currency_code: string } | null {
  const data = (metadata ?? {}) as Record<string, unknown>
  const maxAmount = Number(data.bank_max_amount)
  const currencyCode = data.bank_currency_code
  if (
    !Number.isFinite(maxAmount) ||
    maxAmount <= 0 ||
    typeof currencyCode !== "string"
  ) {
    return null
  }
  return { max_amount: maxAmount, currency_code: currencyCode }
}

// Pagly: the promotion as the compute-actions helpers read it, with no
// campaign, so they skip the budget check.
function withoutCampaign<T extends object>(promotion: T): T {
  return Object.create(promotion, {
    campaign: { value: undefined, enumerable: true },
  })
}

// Pagly: the promotion as the compute-actions helpers read it, with its amounts
// worked out on prices that include tax, however it was saved.
function onPricesWithTax<T extends object>(promotion: T): T {
  return Object.create(promotion, {
    is_tax_inclusive: { value: true, enumerable: true },
  })
}

// Pagly: scales item adjustments down so their sum does not exceed the cap.
// The adjustments and the cap include tax; the applied amounts, which the
// promotions after this one read, don't.
function capItemActions(
  actions: PromotionTypes.ComputeActions[],
  maxAmount: number,
  items: PromotionTypes.ComputeActionItemLine[],
  appliedPromotionsMap: Map<string, number>
) {
  const adjustments = actions.filter(
    (action): action is PromotionTypes.AddItemAdjustmentAction =>
      action.action === ComputedActions.ADD_ITEM_ADJUSTMENT
  )
  const total = adjustments.reduce(
    (sum, action) => MathBN.add(sum, action.amount),
    MathBN.convert(0)
  )
  if (MathBN.lte(total, maxAmount)) {
    return
  }

  const itemsById = new Map(items.map((item) => [item.id, item]))
  const ratio = MathBN.div(maxAmount, total)
  for (const action of adjustments) {
    const item = itemsById.get(action.item_id)!
    const capped = MathBN.mult(action.amount, ratio)
    const takenBack = MathBN.mult(
      MathBN.sub(action.amount, capped),
      MathBN.div(item.subtotal, item.original_total)
    )
    const applied = appliedPromotionsMap.get(action.item_id) ?? 0
    appliedPromotionsMap.set(
      action.item_id,
      MathBN.sub(applied, takenBack) as unknown as number
    )
    action.amount = capped
  }
}
