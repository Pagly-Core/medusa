import { BigNumberInput } from "@medusajs/framework/types"
import {
  ChangeActionType,
  MathBN,
  MedusaError,
} from "@medusajs/framework/utils"
import { OrderChangeProcessing } from "../calculate-order-change"
import { setActionReference } from "../set-action-reference"
import { OrderReferences } from "@types"

/**
 * Pagly: how many units of a line can still be asked back: sent (the greater of
 * shipped and delivered; only prepared isn't sent, unless the line doesn't
 * ship), less those on their way back, back, damaged, and those a claim wrote
 * off and left with the customer (`units-kept-by-claims.ts`). Upstream counted
 * fulfilled less requested, so a unit already back could be returned again.
 */
function getReturnableQuantity(
  item: OrderReferences["currentOrder"]["items"][0],
  keptByClaims: BigNumberInput
) {
  const { detail } = item
  const sent = MathBN.max(
    detail.shipped_quantity ?? 0,
    detail.delivered_quantity ?? 0,
    item.requires_shipping === false ? detail.fulfilled_quantity ?? 0 : 0
  )

  return MathBN.sub(
    sent,
    detail.return_requested_quantity ?? 0,
    detail.return_received_quantity ?? 0,
    detail.return_dismissed_quantity ?? 0,
    keptByClaims
  )
}

OrderChangeProcessing.registerActionType(ChangeActionType.RETURN_ITEM, {
  isDeduction: true,
  operation({ action, currentOrder, options }) {
    const existing = currentOrder.items.find(
      (item) => item.id === action.details.reference_id
    )!

    existing.detail.return_requested_quantity ??= 0
    existing.detail.return_requested_quantity = MathBN.add(
      existing.detail.return_requested_quantity,
      action.details.quantity
    )

    setActionReference(existing, action, options)

    return MathBN.mult(existing.unit_price, action.details.quantity)
  },
  validate({ action, currentOrder, options }) {
    const refId = action.details?.reference_id
    if (refId == null) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Details reference ID is required."
      )
    }

    const existing = currentOrder.items.find((item) => item.id === refId)

    if (!existing) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Item ID "${refId}" not found.`
      )
    }

    if (!action.details?.quantity) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Quantity to return of item ${refId} is required.`
      )
    }

    const quantityAvailable = getReturnableQuantity(
      existing,
      options?.unitsKeptByClaims?.[refId] ?? 0
    )

    const greater = MathBN.gt(action.details?.quantity, quantityAvailable)
    if (greater) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Cannot request to return more items than what was sent and hasn't come back for item ${refId}.`
      )
    }
  },
})
