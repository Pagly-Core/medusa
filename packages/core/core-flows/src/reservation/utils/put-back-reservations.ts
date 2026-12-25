import type {
  IInventoryService,
  ReservationItemDTO,
  UpdateReservationItemInput,
} from "@medusajs/framework/types"

/** What `putBackReservations` needs of a reservation. */
export type ReservationToPutBack = UpdateReservationItemInput & {
  allow_backorder: boolean
}

/**
 * Pagly: gives reservations what they already had. Those units were never free,
 * so they aren't asked of the stock, which may be short by now. Each keeps its
 * own `allow_backorder`. Call it holding the lock of their inventory items.
 */
export const putBackReservations = async (
  inventory: IInventoryService,
  reservations: ReservationToPutBack[]
): Promise<ReservationItemDTO[]> => {
  if (!reservations.length) {
    return []
  }

  await inventory.updateReservationItems(
    reservations.map((reservation) => ({
      ...reservation,
      allow_backorder: true,
    }))
  )

  return await inventory.updateReservationItems(
    reservations.map(({ id, allow_backorder }) => ({ id, allow_backorder }))
  )
}
