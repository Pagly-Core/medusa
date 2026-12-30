import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import {
  arrayDifference,
  ContainerRegistrationKeys,
  deduplicate,
  Modules,
} from "@medusajs/framework/utils"
import type { RemoteQueryFunction } from "@medusajs/framework/types"
import {
  IInventoryService,
  IProductModuleService,
  LinkDefinition,
} from "@medusajs/types"
import { createDefaultInventoryItem } from "../utils/create-default-inventory-item"

export const createProductVariantsDefaultInventoryStepId =
  "create-product-variants-default-inventory"

export type CreateProductVariantsDefaultInventoryStepInput = {
  variantIds: string[]
}

/**
 * Variants that already have an inventory item linked are left untouched, so
 * toggling `manage_inventory` off and back on does not stack duplicate items.
 */
async function getVariantIdsWithoutInventory(
  variantIds: string[],
  query: Omit<RemoteQueryFunction, symbol>
): Promise<string[]> {
  const { data: variantInventoryItems } = await query.graph({
    entity: "product_variant_inventory_item",
    fields: ["variant_id"],
    filters: {
      variant_id: variantIds,
    },
  })

  return arrayDifference(
    variantIds,
    variantInventoryItems.map((item) => item.variant_id)
  )
}

/**
 * Pagly: the inventory items these SKUs have and no variant sells from, by
 * SKU. Turning `manage_inventory` off only unlinks a variant's item: it keeps
 * the SKU and its stock, and a second item of the same SKU is refused.
 */
async function getUnlinkedItemIds(
  skus: string[],
  inventoryService: IInventoryService,
  query: Omit<RemoteQueryFunction, symbol>
): Promise<Map<string, string>> {
  if (!skus.length) {
    return new Map()
  }

  const items = await inventoryService.listInventoryItems(
    { sku: skus },
    { select: ["id", "sku"], take: skus.length }
  )

  if (!items.length) {
    return new Map()
  }

  const { data: links } = await query.graph({
    entity: "product_variant_inventory_item",
    fields: ["inventory_item_id"],
    filters: {
      inventory_item_id: items.map(({ id }) => id),
    },
  })
  const linked = new Set(links.map((link) => link.inventory_item_id))

  return new Map(
    items.filter(({ id }) => !linked.has(id)).map(({ id, sku }) => [sku!, id])
  )
}

export const createProductVariantsDefaultInventoryStep = createStep(
  createProductVariantsDefaultInventoryStepId,
  async (
    data: CreateProductVariantsDefaultInventoryStepInput,
    { container }
  ) => {
    const variantIds = deduplicate(data.variantIds ?? []).filter(Boolean)

    if (!variantIds.length) {
      return new StepResponse(void 0)
    }

    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const link = container.resolve(ContainerRegistrationKeys.LINK)

    const variantIdsWithoutInventory = await getVariantIdsWithoutInventory(
      variantIds,
      query
    )

    if (!variantIdsWithoutInventory.length) {
      return new StepResponse(void 0)
    }

    const productService: IProductModuleService = container.resolve(
      Modules.PRODUCT
    )

    // Pagly: the product's title names each variant's inventory item
    const variants = await productService.listProductVariants(
      { id: variantIdsWithoutInventory },
      { relations: ["product"] }
    )

    if (!variants.length) {
      return new StepResponse(void 0)
    }

    const inventoryService: IInventoryService = container.resolve(
      Modules.INVENTORY
    )

    // Pagly: a variant counted again takes up the stock its SKU had
    const unlinkedItemIds = await getUnlinkedItemIds(
      variants.flatMap(({ sku }) => sku || []),
      inventoryService,
      query
    )
    const itemIds = new Map(
      variants.flatMap(({ id, sku }) => {
        const itemId = sku && unlinkedItemIds.get(sku)
        return itemId ? [[id, itemId]] : []
      })
    )
    const variantsWithoutItem = variants.filter(({ id }) => !itemIds.has(id))

    const createdItems = variantsWithoutItem.length
      ? await inventoryService.createInventoryItems(
          variantsWithoutItem.map((variant) =>
            createDefaultInventoryItem(variant, variant.product?.title)
          )
        )
      : []

    variantsWithoutItem.forEach(({ id }, index) =>
      itemIds.set(id, createdItems[index].id)
    )

    const links: LinkDefinition[] = variants.map(({ id }) => ({
      [Modules.PRODUCT]: { variant_id: id },
      [Modules.INVENTORY]: { inventory_item_id: itemIds.get(id)! },
      data: { required_quantity: 1 },
    }))

    await link.create(links)

    return new StepResponse(void 0, {
      inventoryItemIds: createdItems.map((item) => item.id),
      links,
    })
  },
  async (createdInventory, { container }) => {
    if (!createdInventory) {
      return
    }

    const link = container.resolve(ContainerRegistrationKeys.LINK)
    const inventoryService = container.resolve(Modules.INVENTORY)

    await link.dismiss(createdInventory.links)
    // Pagly: only the items made here; one taken up again keeps its stock
    if (createdInventory.inventoryItemIds.length) {
      await inventoryService.deleteInventoryItems(
        createdInventory.inventoryItemIds
      )
    }
  }
)
