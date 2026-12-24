import type { PricingTypes } from "@medusajs/framework/types"
import { PricingRuleOperator } from "@medusajs/framework/utils"

/**
 * Pagly: a stored price as the pricing module takes it, for an undo to save it
 * back whole. The module reads a price's conditions as `price_rules` and takes
 * them as `rules`.
 */
export const getPriceToRestore = (price: PricingTypes.PriceDTO) => ({
  id: price.id,
  title: price.title,
  currency_code: price.currency_code!,
  amount: price.amount!,
  min_quantity: price.min_quantity,
  max_quantity: price.max_quantity,
  // Always sent, so a condition that the save added is removed
  rules: getRulesToRestore(price.price_rules ?? []),
})

const getRulesToRestore = (
  priceRules: PricingTypes.PriceRuleDTO[]
): PricingTypes.CreatePriceSetPriceRules => {
  const conditions: Record<string, PricingTypes.PriceRuleDTO[]> = {}

  for (const rule of priceRules) {
    ;(conditions[rule.attribute] ??= []).push(rule)
  }

  const rules: PricingTypes.CreatePriceSetPriceRules = {}

  for (const [attribute, [first, ...others]] of Object.entries(conditions)) {
    rules[attribute] =
      first.operator === PricingRuleOperator.EQ && !others.length
        ? first.value
        : // Values are stored as text and taken as numbers
          [first, ...others].map(({ operator, value }) => ({
            operator,
            value: Number(value),
          }))
  }

  return rules
}
