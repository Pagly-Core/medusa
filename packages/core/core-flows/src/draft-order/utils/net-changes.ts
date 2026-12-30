import type { OrderChangeActionDTO } from "@medusajs/framework/types"
import type { ChangeActionType } from "@medusajs/framework/utils"

/**
 * Pagly: what an edit did to each thing it changed, by its first and last
 * action on it. The first says how the thing was before the edit, whatever
 * the edit did to it later, and the last how it is now.
 */
export function getNetChanges(
  actions: OrderChangeActionDTO[] | undefined,
  types: ChangeActionType[]
) {
  const changes = new Map<
    string,
    { id: string; first: OrderChangeActionDTO; last: OrderChangeActionDTO }
  >()

  const ordered = (actions ?? [])
    .filter(({ action }) => types.includes(action as ChangeActionType))
    .sort((a, b) => a.ordering - b.ordering)

  for (const action of ordered) {
    const id = action.reference_id
    changes.set(id, {
      id,
      first: changes.get(id)?.first ?? action,
      last: action,
    })
  }

  return [...changes.values()]
}
