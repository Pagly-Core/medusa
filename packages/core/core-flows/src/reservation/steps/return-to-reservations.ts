import type { InventoryTypes } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { putBackReservations } from "../utils/put-back-reservations"

/**
 * The reservations to give their units back to.
 */
export type ReturnToReservationsStepInput = {
  /**
   * Those that were used up, to create again.
   */
  create: InventoryTypes.CreateReservationItemInput[]
  /**
   * Those that still hold some units, with the quantity they get back to.
   */
  update: Pick<InventoryTypes.UpdateReservationItemInput, "id" | "quantity">[]
}

export const returnToReservationsStepId = "return-to-reservations"
/**
 * Pagly: this step reserves again the units a fulfillment took. They are the
 * order's, so they are reserved also when the location is short of stock. Run
 * it before the units are stocked again: nobody else can take them then.
 */
export const returnToReservationsStep = createStep(
  returnToReservationsStepId,
  async ({ create, update }: ReturnToReservationsStepInput, { container }) => {
    const inventory = container.resolve(Modules.INVENTORY)
    const locking = container.resolve(Modules.LOCKING)

    const before = update.length
      ? await inventory.listReservationItems(
          { id: update.map(({ id }) => id) },
          { select: ["id", "inventory_item_id", "quantity", "allow_backorder"] }
        )
      : []
    const allowsBackorder = new Map(
      before.map(({ id, allow_backorder }) => [id, !!allow_backorder])
    )
    const lockingKeys = Array.from(
      new Set([...create, ...before].map((r) => r.inventory_item_id))
    )

    const created = await locking.execute(lockingKeys, async () => {
      const created = create.length
        ? await inventory.createReservationItems(
            create.map((item) => ({ ...item, allow_backorder: true }))
          )
        : []

      try {
        await putBackReservations(inventory, [
          ...update.map((item) => ({
            ...item,
            allow_backorder: allowsBackorder.get(item.id) ?? false,
          })),
          ...created.map(({ id }, index) => ({
            id,
            allow_backorder: !!create[index].allow_backorder,
          })),
        ])
      } catch (error) {
        if (created.length) {
          await inventory.deleteReservationItems(created.map(({ id }) => id))
        }
        throw error
      }

      return created
    })

    return new StepResponse(created, {
      lockingKeys,
      created: created.map(({ id }) => id),
      before: before.map(({ id, quantity }) => ({ id, quantity })),
    })
  },
  async (data, { container }) => {
    if (!data) {
      return
    }

    const inventory = container.resolve(Modules.INVENTORY)
    const locking = container.resolve(Modules.LOCKING)

    await locking.execute(data.lockingKeys, async () => {
      if (data.created.length) {
        await inventory.deleteReservationItems(data.created)
      }
      if (data.before.length) {
        await inventory.updateReservationItems(data.before)
      }
    })
  }
)
