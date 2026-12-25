import { AdminOrderLineItem, AdminReturnItem } from "@medusajs/types"

/**
 * Pagly: how many units of a line the customer was sent: only prepared isn't
 * sent, unless the line doesn't ship.
 */
export function getSentQuantity(item: AdminOrderLineItem): number {
  const {
    shipped_quantity = 0,
    delivered_quantity = 0,
    fulfilled_quantity = 0,
  } = item.detail

  return Math.max(
    shipped_quantity,
    delivered_quantity,
    item.requires_shipping === false ? fulfilled_quantity : 0
  )
}

/**
 * Pagly: how many units of a line can still be asked back, as the server
 * counts them (`return-item.ts` in the order module): sent, less those on
 * their way back, back, damaged, and those a claim left with the customer.
 */
export function getReturnableQuantity(
  item: AdminOrderLineItem,
  keptByClaims = 0
): number {
  const {
    return_requested_quantity = 0,
    return_received_quantity = 0,
    return_dismissed_quantity = 0,
  } = item.detail

  return (
    getSentQuantity(item) -
    return_requested_quantity -
    return_received_quantity -
    return_dismissed_quantity -
    keptByClaims
  )
}

type ItemQuantity = { item_id: string; quantity: number }

export type ClaimUnits = {
  canceled_at?: string | null
  claim_items?: (ItemQuantity & { is_additional_item?: boolean })[]
  return?: { canceled_at?: string | null; items?: ItemQuantity[] } | null
}

const addUp = (items: ItemQuantity[], itemId: string) =>
  items
    .filter((item) => item.item_id === itemId)
    .reduce((sum, item) => sum + item.quantity, 0)

/**
 * Pagly: how many units of each line were settled by a claim and stay with the
 * customer: those it wrote off, less those it asked back, as the server counts
 * them (`units-kept-by-claims.ts` in the order module).
 */
export function getUnitsKeptByClaims(
  claims: ClaimUnits[]
): Record<string, number> {
  const kept: Record<string, number> = {}

  for (const claim of claims.filter((claim) => !claim.canceled_at)) {
    const askedBack = claim.return?.canceled_at ? [] : claim.return?.items ?? []
    const written = (claim.claim_items ?? []).filter(
      (item) => !item.is_additional_item
    )

    for (const itemId of new Set(written.map((item) => item.item_id))) {
      kept[itemId] =
        (kept[itemId] ?? 0) +
        Math.max(addUp(written, itemId) - addUp(askedBack, itemId), 0)
    }
  }

  return kept
}

/** Pagly: how many units of each line a return still waits for. */
export function getUnitsToReceive(
  items: Pick<AdminReturnItem, "item_id" | "quantity" | "received_quantity">[]
): Record<string, number> {
  const left: Record<string, number> = {}

  for (const { item_id, quantity, received_quantity } of items) {
    left[item_id] = (left[item_id] ?? 0) + quantity - (received_quantity ?? 0)
  }

  return left
}
