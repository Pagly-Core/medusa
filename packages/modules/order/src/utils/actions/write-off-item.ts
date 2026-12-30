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
 * Pagly: how many units of a line can still be claimed: ordered, less those on
 * their way back, back, damaged, and those an earlier claim left with the
 * customer (`units-kept-by-claims.ts`). What this change writes off counts once
 * with what it asks back: they are the same units, whichever comes first.
 * Upstream counted ordered less written off, so a unit already back, and paid
 * back, could be claimed too.
 */
function getClaimableQuantity(
  item: OrderReferences["currentOrder"]["items"][0],
  { action, actions, options }: OrderReferences
) {
  const { detail } = item
  const soFar = (type: ChangeActionType) =>
    actions
      .slice(0, actions.indexOf(action))
      .filter((a) => a.action === type && a.details?.reference_id === item.id)
      .reduce<BigNumberInput>(
        (sum, a) => MathBN.add(sum, a.details.quantity),
        0
      )
  const returnedBefore = MathBN.sub(
    MathBN.add(
      detail?.return_requested_quantity ?? 0,
      detail?.return_received_quantity ?? 0,
      detail?.return_dismissed_quantity ?? 0
    ),
    soFar(ChangeActionType.RETURN_ITEM)
  )

  return MathBN.min(
    MathBN.sub(item.quantity ?? 0, detail?.written_off_quantity ?? 0),
    MathBN.sub(
      item.quantity ?? 0,
      returnedBefore,
      options?.unitsKeptByClaims?.[item.id] ?? 0,
      soFar(ChangeActionType.WRITE_OFF_ITEM)
    )
  )
}

OrderChangeProcessing.registerActionType(ChangeActionType.WRITE_OFF_ITEM, {
  operation({ action, currentOrder, options }) {
    const existing = currentOrder.items.find(
      (item) => item.id === action.details.reference_id
    )!

    existing.detail.written_off_quantity ??= 0
    existing.detail.written_off_quantity = MathBN.add(
      existing.detail.written_off_quantity,
      action.details.quantity
    )

    setActionReference(existing, action, options)
  },
  validate(references) {
    const { action, currentOrder } = references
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
        `Quantity to write-off item ${refId} is required.`
      )
    }

    if (MathBN.lte(action.details.quantity, 0)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Quantity to write-off item ${refId} must be greater than 0.`
      )
    }

    const quantityAvailable = getClaimableQuantity(existing, references)
    const greater = MathBN.gt(action.details?.quantity, quantityAvailable)
    if (greater) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Cannot claim more items than what was ordered."
      )
    }
  },
})
