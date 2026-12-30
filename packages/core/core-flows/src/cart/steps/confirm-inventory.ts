import type {
  BigNumberInput,
  IInventoryService,
} from "@medusajs/framework/types"
import {
  deduplicate,
  MathBN,
  MedusaError,
  Modules,
  promiseAll,
} from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

/**
 * The details of the cart items to confirm their inventory availability.
 */
export interface ConfirmVariantInventoryStepInput {
  /**
   * The items to confirm inventory for.
   */
  items: {
    /**
     * The ID of the inventory item associated with the line item's variant.
     */
    inventory_item_id: string
    /**
     * The number of units a single quantity is equivalent to. For example, if a customer orders one quantity of the variant, Medusa checks the availability of the quantity multiplied by the
     * value set for `required_quantity`. When the customer orders the quantity, Medusa reserves the ordered quantity multiplied by the value set for `required_quantity`.
     */
    required_quantity: number
    /**
     * Whether the variant can be ordered even if it's out of stock. If a variant has this enabled, the step doesn't throw an error.
     */
    allow_backorder: boolean
    /**
     * The quantity in the cart.
     */
    quantity: BigNumberInput
    /**
     * The ID of the stock locations that the inventory quantity is available in.
     */
    location_ids: string[]
  }[]
}

export const confirmInventoryStepId = "confirm-inventory-step"
/**
 * This step validates that items in the cart have sufficient inventory quantity.
 * Items that share an inventory item must fit in its stock together.
 * If an item doesn't have sufficient inventory, an error is thrown.
 *
 * @example
 * confirmInventoryStep({
 *   items: [
 *     {
 *       inventory_item_id: "iitem_123",
 *       required_quantity: 1,
 *       allow_backorder: false,
 *       quantity: 1,
 *       location_ids: ["sloc_123"]
 *     }
 *   ]
 * })
 */
export const confirmInventoryStep = createStep(
  confirmInventoryStepId,
  async (data: ConfirmVariantInventoryStepInput, { container }) => {
    if (!data.items?.length) {
      return new StepResponse([], [])
    }

    const inventoryService = container.resolve<IInventoryService>(
      Modules.INVENTORY
    )

    // Pagly: the lines that share an inventory item are added up, and asked of
    // all their locations. One that allows a backorder doesn't count.
    const asked = new Map<
      string,
      { quantity: BigNumberInput; location_ids: string[] }
    >()
    for (const item of data.items) {
      if (item.allow_backorder) {
        continue
      }

      const others = asked.get(item.inventory_item_id)
      asked.set(item.inventory_item_id, {
        quantity: MathBN.add(
          others?.quantity ?? 0,
          MathBN.mult(item.quantity, item.required_quantity)
        ),
        location_ids: deduplicate([
          ...(others?.location_ids ?? []),
          ...item.location_ids,
        ]),
      })
    }

    // TODO: Should be bulk
    const inventoryCoverage = await promiseAll(
      Array.from(asked, ([inventoryItemId, { quantity, location_ids }]) =>
        inventoryService.confirmInventory(
          inventoryItemId,
          location_ids,
          quantity
        )
      )
    )

    if (inventoryCoverage.some((hasCoverage) => !hasCoverage)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Some variant does not have the required inventory`,
        MedusaError.Codes.INSUFFICIENT_INVENTORY
      )
    }

    return new StepResponse(null)
  }
)
