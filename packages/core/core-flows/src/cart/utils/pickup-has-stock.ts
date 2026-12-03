import { BigNumberInput } from "@medusajs/framework/types"
import { MathBN } from "@medusajs/framework/utils"

type PickupItem = {
  quantity: BigNumberInput
  variant?: {
    manage_inventory?: boolean | null
    allow_backorder?: boolean | null
    inventory_items?: {
      inventory_item_id: string
      required_quantity?: number | null
      inventory: {
        requires_shipping?: boolean | null
        location_levels?: {
          location_id: string
          available_quantity?: BigNumberInput | null
        }[]
      }
    }[]
  } | null
}

/**
 * Pagly (decision 2026-12-03, Albura N-67): whether a pickup's items can be
 * reserved at some location of the cart's sales channel, not only at the
 * pickup point. It mirrors how `prepareConfirmInventoryInput` reserves them
 * when the cart completes: each inventory item of a line at ONE location (a
 * line is never split across locations), the pickup point first, and what the
 * earlier lines take counted against the later ones.
 */
export const pickupHasStock = ({
  items,
  pickupLocationId,
  channelLocationIds,
}: {
  items: PickupItem[]
  pickupLocationId: string
  channelLocationIds: string[]
}): boolean => {
  const locationIds = [
    pickupLocationId,
    ...channelLocationIds.filter((id) => id !== pickupLocationId),
  ].filter((id) => channelLocationIds.includes(id))
  const taken = new Map<string, BigNumberInput>()

  for (const item of items) {
    if (!item.variant?.manage_inventory || item.variant.allow_backorder) {
      continue
    }

    for (const inventoryItem of item.variant.inventory_items ?? []) {
      if (!inventoryItem.inventory.requires_shipping) {
        continue
      }

      const id = inventoryItem.inventory_item_id
      const needed = MathBN.mult(
        inventoryItem.required_quantity ?? 1,
        item.quantity
      )
      const levels = inventoryItem.inventory.location_levels ?? []
      const remainingAt = (locationId: string) =>
        MathBN.sub(
          levels.find((level) => level.location_id === locationId)
            ?.available_quantity ?? 0,
          taken.get(`${locationId}:${id}`) ?? 0
        )

      const locationId = locationIds.find((locationId) =>
        MathBN.gte(remainingAt(locationId), needed)
      )

      if (!locationId) {
        return false
      }

      const key = `${locationId}:${id}`
      taken.set(key, MathBN.add(taken.get(key) ?? 0, needed))
    }
  }

  return true
}
