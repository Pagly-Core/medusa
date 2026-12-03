import { BigNumberInput } from "@medusajs/framework/types"
import { MathBN, MedusaError } from "@medusajs/framework/utils"

type Reservation = {
  line_item_id?: string | null
  inventory_item_id: string
  location_id: string
}

type Level = {
  inventory_item_id: string
  location_id: string
  stocked_quantity?: BigNumberInput | null
  reserved_quantity?: BigNumberInput | null
}

type FulfilledItem = {
  id: string
  title?: string | null
  quantity: BigNumberInput
  variant?: {
    inventory_items?: {
      required_quantity?: number | null
      inventory: { id: string }
    }[]
  } | null
}

/**
 * Pagly (decision 2026-12-03, Albura N-67): the stock location a pickup's
 * fulfilment takes its stock from. A pickup point offers what any location of
 * the sales channel holds, so the order may be reserved at the Depósito while
 * the shopper collects at the Showroom.
 *
 * Where the pickup point holds what the items need, nothing changes: the
 * fulfilment is there and the reservations move to it, as upstream does.
 * Where it doesn't (no level, or too little), the fulfilment is at the one
 * location the items are reserved at, so the stock leaves from there and
 * canceling the fulfilment puts it back there. The pickup point stays the
 * order's shipping method. Items reserved at several locations the pickup
 * point can't cover are refused: they are fulfilled one location at a time.
 * Any other fulfilment keeps the location it was given.
 */
export const pickupStockLocationId = ({
  requestedLocationId,
  isPickup,
  items,
  quantities,
  reservations,
  levels,
}: {
  requestedLocationId?: string | null
  isPickup: boolean
  /** The order's items being fulfilled. */
  items: FulfilledItem[]
  /** The quantity fulfilled of each item, by item ID. */
  quantities: Record<string, BigNumberInput | undefined>
  reservations: Reservation[]
  /** The inventory levels at the requested location. */
  levels: Level[]
}): string | null | undefined => {
  if (!isPickup || !requestedLocationId) {
    return requestedLocationId
  }

  const needed = new Map<string, BigNumberInput>()
  const reservedAt = new Set<string>()
  let someAtPickupPoint = false

  for (const item of items) {
    const quantity = quantities[item.id] ?? item.quantity

    for (const reservation of reservations) {
      if (reservation.line_item_id !== item.id) {
        continue
      }

      if (reservation.location_id === requestedLocationId) {
        someAtPickupPoint = true
        continue
      }

      const requiredQuantity =
        item.variant?.inventory_items?.find(
          (inventoryItem) =>
            inventoryItem.inventory.id === reservation.inventory_item_id
        )?.required_quantity ?? 1

      needed.set(
        reservation.inventory_item_id,
        MathBN.add(
          needed.get(reservation.inventory_item_id) ?? 0,
          MathBN.mult(quantity, requiredQuantity)
        )
      )
      reservedAt.add(reservation.location_id)
    }
  }

  if (!reservedAt.size) {
    return requestedLocationId
  }

  const pickupPointHasIt = Array.from(needed.entries()).every(
    ([inventoryItemId, quantity]) => {
      const level = levels.find(
        (level) =>
          level.inventory_item_id === inventoryItemId &&
          level.location_id === requestedLocationId
      )

      return (
        !!level &&
        MathBN.gte(
          MathBN.sub(level.stocked_quantity ?? 0, level.reserved_quantity ?? 0),
          quantity
        )
      )
    }
  )

  if (pickupPointHasIt) {
    return requestedLocationId
  }

  if (reservedAt.size === 1 && !someAtPickupPoint) {
    return Array.from(reservedAt)[0]
  }

  throw new MedusaError(
    MedusaError.Types.INVALID_DATA,
    `The items are reserved at several stock locations, and the pickup location ${requestedLocationId} doesn't hold their stock: fulfill the items reserved at each location separately.`
  )
}
