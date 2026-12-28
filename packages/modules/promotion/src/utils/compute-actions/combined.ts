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

  const discounts = new Map(
    eligible.map((entry) => [
      entry.promotion.code!,
      discountsAlone(entry, context),
    ])
  )
  const refused = new Map<string, PromotionTypes.ComputeActions[]>()

  // A promotion whose budget runs out leaves its lines to the others, so the
  // lines are shared out again without it.
  for (;;) {
    const competing = eligible.filter(
      ({ promotion }) => !refused.has(promotion.code!)
    )
    const wonLines = shareOutLines(competing, discounts, context)
    const outcomes = new Map(refused)
    const state = newState()
    let exceeded = false

    for (const entry of competing) {
      const code = entry.promotion.code!
      const won = wonLines.get(code)

      if (!won?.size) {
        if (discounts.get(code)!.size) {
          outcomes.set(code, [
            { action: ComputedActions.PROMOTION_NOT_COMBINED, code },
          ])
        }
        continue
      }

      const actions = computePromotion(entry, context, state, won)
      if (isBudgetExceeded(actions)) {
        refused.set(code, actions)
        exceeded = true
        break
      }
      outcomes.set(code, actions)
    }

    if (!exceeded) {
      return outcomes
    }
  }
}

type LineDiscount = (remaining: BigNumberInput) => BigNumberInput

/** What a promotion would take off each line if it were the only one. */
function discountsAlone(
  { promotion }: EligiblePromotion,
  context: PromotionTypes.ComputeActionContext
): Map<string, LineDiscount> {
  const state = newState()
  computePromotion(
    {
      promotion: withoutCampaign(promotion),
      combination: { kind: "code", combines_with: [] },
    },
    context,
    state
  )

  const amounts = lineAmounts(context)
  const isShare =
    promotion.type !== PromotionType.BUYGET &&
    promotion.application_method?.type === ApplicationMethodType.PERCENTAGE &&
    !(promotion.type === PromotionType.BANK && readBankCap(promotion.metadata))

  return new Map(
    [...state.appliedValues]
      .filter(([, value]) => MathBN.gt(value, 0))
      .map(([id, value]) => {
        const share = MathBN.div(value, amounts.get(id)!)
        return [
          id,
          (remaining) =>
            isShare
              ? MathBN.mult(remaining, share)
              : MathBN.min(value, remaining),
        ]
      })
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
    // The lines bought count whoever discounts them, so it reads every line and
    // gives up its discount on the ones another promotion won.
    const all = getComputedActionsForBuyGet(
      promotion,
      context[ApplicationMethodTargetType.ITEMS]!,
      state.appliedValues,
      state.buyItems,
      state.targetItems,
      attributeUsage,
      state.budgetAllottedAmounts
    )
    actions = all.filter((action) => {
      const id = adjustedLine(action)
      if (!onlyLines || !id || onlyLines.has(id)) {
        return true
      }
      const before = appliedBefore.get(id)
      before === undefined
        ? state.appliedValues.delete(id)
        : state.appliedValues.set(id, before)
      const budgetId = promotion.campaign?.budget?.id
      if (budgetId && state.budgetAllottedAmounts.has(budgetId)) {
        state.budgetAllottedAmounts.set(
          budgetId,
          MathBN.sub(
            state.budgetAllottedAmounts.get(budgetId)!,
            (action as PromotionTypes.AddItemAdjustmentAction).amount
          )
        )
      }
      return false
    })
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
