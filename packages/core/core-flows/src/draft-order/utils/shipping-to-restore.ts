import type { OrderChangeActionDTO } from "@medusajs/framework/types"
import { ChangeActionType, isDefined } from "@medusajs/framework/utils"
import type { RestoreDraftOrderShippingMethodsStepInput } from "../steps/restore-draft-order-shipping-methods"
import { getNetChanges } from "./net-changes"

type ShippingToRestore =
  RestoreDraftOrderShippingMethodsStepInput["shippingMethods"][0]

const PRICE = [
  "shipping_option_id",
  "amount",
  "is_custom_amount",
  "is_tax_inclusive",
]
const NAME = ["name", "data"]

/** What an action keeps of these fields, as they were before it or as it left them. */
const kept = (
  action: OrderChangeActionDTO | undefined,
  side: "old" | "new",
  fields: string[]
) =>
  Object.fromEntries(
    fields.map((field) => [field, action?.details?.[`${side}_${field}`]])
  )

/**
 * Pagly: how the draft's own ways to ship were before an edit, and how the
 * edit left them. One the edit added goes away with it, so there is nothing
 * to put back on it.
 */
export function getShippingToRestore(
  actions: OrderChangeActionDTO[] | undefined,
  methodIds: string[]
): ShippingToRestore[] {
  // Only a change to another option keeps a name: the first of those has the one the draft had.
  const renamed = new Map(
    getNetChanges(
      actions?.filter(({ details }) => isDefined(details?.old_name)),
      [ChangeActionType.SHIPPING_UPDATE]
    ).map((change) => [change.id, change])
  )

  return getNetChanges(actions, [ChangeActionType.SHIPPING_UPDATE])
    .filter(({ id }) => methodIds.includes(id))
    .map(({ id, first, last }) => ({
      id,
      before: {
        ...kept(first, "old", PRICE),
        ...kept(renamed.get(id)?.first, "old", NAME),
      } as ShippingToRestore["before"],
      after: {
        ...kept(last, "new", PRICE),
        ...kept(renamed.get(id)?.last, "new", NAME),
      } as ShippingToRestore["after"],
    }))
}
