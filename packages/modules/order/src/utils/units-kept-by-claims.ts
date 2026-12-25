import { BigNumberInput } from "@medusajs/framework/types"
import { MathBN } from "@medusajs/framework/utils"

type ItemQuantity = { item_id: string; quantity: BigNumberInput }

type Claim = {
  canceled_at?: Date | string | null
  claim_items?: (ItemQuantity & { is_additional_item?: boolean })[]
  return?: { canceled_at?: Date | string | null; items?: ItemQuantity[] } | null
}

/**
 * Pagly: how many units of each line were settled by a claim and stay with the
 * customer: those it wrote off, less those it asked back. A line's own counts
 * can't tell: a unit written off and asked back is in two of them. A return
 * closed with part of its units, or canceled, leaves the rest with the customer.
 *
 * The dashboard counts the same in its `lib/rma.ts`.
 */
export function getUnitsKeptByClaims(
  claims: Claim[]
): Record<string, BigNumberInput> {
  const kept: Record<string, BigNumberInput> = {}

  for (const claim of claims.filter((claim) => !claim.canceled_at)) {
    const askedBack = claim.return?.canceled_at ? [] : claim.return?.items ?? []
    const written = (claim.claim_items ?? []).filter(
      (item) => !item.is_additional_item
    )

    for (const itemId of new Set(written.map((item) => item.item_id))) {
      const units = (items: ItemQuantity[]) =>
        items
          .filter((item) => item.item_id === itemId)
          .reduce<BigNumberInput>(
            (sum, item) => MathBN.add(sum, item.quantity),
            0
          )

      kept[itemId] = MathBN.add(
        kept[itemId] ?? 0,
        MathBN.max(MathBN.sub(units(written), units(askedBack)), 0)
      )
    }
  }

  return kept
}
