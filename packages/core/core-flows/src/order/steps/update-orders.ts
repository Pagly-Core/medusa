import {
  FilterableOrderProps,
  IOrderModuleService,
  UpdateOrderDTO,
} from "@medusajs/framework/types"
import {
  Modules,
  getSelectsAndRelationsFromObjectArray,
} from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { metadataToRestore } from "../../common/utils/metadata-to-restore"

/**
 * The details of updating the orders.
 */
export type UpdateOrdersStepInput = {
  /**
   * The filters to select the orders to update.
   */
  selector: FilterableOrderProps
  /**
   * The data to update in the orders.
   */
  update: UpdateOrderDTO // TODO: Update to UpdateOrderDTO[]
}

export const updateOrdersStepId = "update-orders"
/**
 * This step updates orders matching the specified filters.
 * 
 * @example
 * const data = updateOrdersStep({
 *   selector: {
 *     id: "order_123"
 *   },
 *   update: {
 *     region_id: "region_123"
 *   }
 * })
 */
export const updateOrdersStep = createStep(
  updateOrdersStepId,
  async (data: UpdateOrdersStepInput, { container }) => {
    const service = container.resolve<IOrderModuleService>(Modules.ORDER)

    const { selects, relations } = getSelectsAndRelationsFromObjectArray([
      data.update,
    ])
    const metadataKeys = Object.keys(data.update.metadata ?? {})

    const prevData = await service.listOrders(data.selector, {
      // Pagly: a key of the metadata can't be selected alone ("metadata.key" answers none of it).
      select: metadataKeys.length ? [...selects, "metadata"] : selects,
      relations,
    })

    const orders = await service.updateOrders(data.selector, data.update)

    return new StepResponse(orders, {
      prevData,
      // Pagly: the undo puts back these keys of the metadata and no other.
      metadataKeys,
    })
  },
  async (dataToCompensate, { container }) => {
    if (!dataToCompensate?.prevData.length) {
      return
    }

    const { prevData, metadataKeys } = dataToCompensate
    const service = container.resolve<IOrderModuleService>(Modules.ORDER)

    await service.updateOrders(
      prevData.map(({ metadata, ...order }) => ({
        ...order,
        ...(metadataKeys.length
          ? { metadata: metadataToRestore(metadata, metadataKeys) }
          : {}),
      })) as UpdateOrderDTO[]
    )
  }
)
