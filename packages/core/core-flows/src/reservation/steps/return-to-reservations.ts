import type {
  IInventoryService,
  InventoryTypes,
} from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import {
  putBackReservations,
  type ReservationToPutBack,
} from "../utils/put-back-reservations"

/**
 * The reservations to give their units back to.
 */
export type ReturnToReservationsStepInput = {
  /**
   * The location the units go back to.
   */
  location_id: string
  /**
   * Those that were used up, to create again at that location.
   */
  create: InventoryTypes.CreateReservationItemInput[]
  /**
   * Those that still hold some units, with the quantity they get back to. They
   * may be at another location by now.
   */
  update: Pick<InventoryTypes.UpdateReservationItemInput, "id" | "quantity">[]
}

/** Leaves the reservations as they were. Call it holding their lock. */
const undoReturn = async (
  inventory: IInventoryService,
  created: string[],
  before: ReservationToPutBack[]
) => {
  if (created.length) {
    await inventory.deleteReservationItems(created)
  }
  await putBackReservations(inventory, before)
}

export const returnToReservationsStepId = "return-to-reservations"
/**
 * Pagly: this step reserves again the units a fulfillment took. They are the
 * order's, so at the location they go back to they are reserved also when it is
 * short of stock. A reservation that is at another location by now asks that
 * one for them, and it is refused when they don't fit there. Run it before the
 * units are stocked again: nobody else can take them then.
 */
export const returnToReservationsStep = createStep(
  returnToReservationsStepId,
  async (
    { location_id, create, update }: ReturnToReservationsStepInput,
    { container }
  ) => {
    const inventory = container.resolve(Modules.INVENTORY)
    const locking = container.resolve(Modules.LOCKING)

    const reservations = update.length
      ? await inventory.listReservationItems(
          { id: update.map(({ id }) => id) },
          {
            select: [
              "id",
              "inventory_item_id",
              "location_id",
              "quantity",
              "allow_backorder",
            ],
          }
        )
      : []
    const before = reservations.map(({ id, quantity, allow_backorder }) => ({
      id,
      quantity,
      allow_backorder: !!allow_backorder,
    }))
    const lockingKeys = Array.from(
      new Set([...create, ...reservations].map((r) => r.inventory_item_id))
    )

    const reservationsById = new Map(reservations.map((r) => [r.id, r]))
    const isElsewhere = ({ id }: { id: string }) =>
      reservationsById.get(id)?.location_id !== location_id
    const elsewhere = update.filter(isElsewhere)
    const here = update.filter((item) => !isElsewhere(item))

    const created = await locking.execute(lockingKeys, async () => {
      // First, because only these can be refused.
      if (elsewhere.length) {
        await inventory.updateReservationItems(elsewhere).catch((error) => {
          throw error?.type === MedusaError.Types.NOT_ALLOWED
            ? new MedusaError(
                MedusaError.Types.NOT_ALLOWED,
                "The fulfillment can't be canceled: what is left to fulfill of its items is reserved at another location, without enough stock there for the units that come back. Fulfill what is left first, move everything reserved for it to the fulfillment's location, or add stock where it is reserved."
              )
            : error
        })
      }

      let created: InventoryTypes.ReservationItemDTO[] = []
      try {
        if (create.length) {
          created = await inventory.createReservationItems(
            create.map((item) => ({ ...item, allow_backorder: true }))
          )
        }
        await putBackReservations(inventory, [
          ...here.map((item) => ({
            ...item,
            allow_backorder: !!reservationsById.get(item.id)?.allow_backorder,
          })),
          ...created.map(({ id }, index) => ({
            id,
            allow_backorder: !!create[index].allow_backorder,
          })),
        ])
      } catch (error) {
        await undoReturn(
          inventory,
          created.map(({ id }) => id),
          before
        )
        throw error
      }

      return created
    })

    return new StepResponse(created, {
      lockingKeys,
      created: created.map(({ id }) => id),
      before,
    })
  },
  async (data, { container }) => {
    if (!data) {
      return
    }

    const inventory = container.resolve(Modules.INVENTORY)
    const locking = container.resolve(Modules.LOCKING)

    await locking.execute(data.lockingKeys, async () => {
      await undoReturn(inventory, data.created, data.before)
    })
  }
)
