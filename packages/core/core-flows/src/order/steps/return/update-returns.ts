import type { UpdateReturnDTO } from "@medusajs/framework/types"
import {
  Modules,
  getSelectsAndRelationsFromObjectArray,
} from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

/**
 * The returns to update.
 */
export type UpdateReturnsStepInput = UpdateReturnDTO[]

export const updateReturnsStepId = "update-returns"
/**
 * This step updates one or more returns.
 */
export const updateReturnsStep = createStep(
  updateReturnsStepId,
  async (data: UpdateReturnsStepInput, { container }) => {
    const service = container.resolve(Modules.ORDER) as any

    const { selects, relations } = getSelectsAndRelationsFromObjectArray(data, {
      objectFields: ["metadata"],
    })
    const dataBeforeUpdate = await service.listReturns(
      { id: data.map((d) => d.id) },
      { relations, select: selects }
    )

    const updated = await service.updateReturns(data)

    // Pagly: only what was updated. A return comes with its order, and giving
    // that back too left the return as updated.
    const toRestore = dataBeforeUpdate.map((before) => {
      const changed = Object.keys(data.find((d) => d.id === before.id)!)
      return Object.fromEntries(
        changed.map((key) => [key, before[key] ?? null])
      )
    })

    return new StepResponse(updated, toRestore)
  },
  async (dataBeforeUpdate, { container }) => {
    if (!dataBeforeUpdate?.length) {
      return
    }

    const service = container.resolve(Modules.ORDER) as any

    await service.updateReturns(dataBeforeUpdate)
  }
)
