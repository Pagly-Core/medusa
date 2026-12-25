import { Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

/**
 * The details of deleting the return items.
 */
export type DeleteReturnItemsStepInput = {
  /**
   * The IDs of the return items to delete.
   */
  ids: string[]
}

export const deleteReturnItemsStepId = "delete-return-items"
/**
 * This step deletes one or more return items.
 */
export const deleteReturnItemsStep = createStep(
  deleteReturnItemsStepId,
  async ({ ids }: DeleteReturnItemsStepInput, { container }) => {
    if (!ids.length) {
      return new StepResponse(void 0, [])
    }

    const service = container.resolve(Modules.ORDER) as any

    await service.softDeleteReturnItems(ids)

    return new StepResponse(void 0, ids)
  },
  async (ids, { container }) => {
    if (!ids?.length) {
      return
    }

    const service = container.resolve(Modules.ORDER) as any

    await service.restoreReturnItems(ids)
  }
)
