import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import {
  arrayDifference,
  ContainerRegistrationKeys,
  deduplicate,
  Modules,
} from "@medusajs/framework/utils"
import type { Link } from "@medusajs/framework/modules-sdk"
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
 * Pagly: by variant, the inventory item it had before it stopped counting its
 * stock. Turning `manage_inventory` off only unlinks the item: it keeps its
 * SKU, and a second one is refused, and its stock. Told by the variant's own
 * unlinked rows and not by the SKU alone, which another product may have left
 * behind; and never one that another variant sells from by now.
 */
async function getPreviousItemIds(
  variants: { id: string; sku?: string | null }[],
  inventoryService: IInventoryService,
  remoteLink: Link
): Promise<Map<string, string>> {
  const links = remoteLink.getLinkModule(
    Modules.PRODUCT,
    "variant_id",
    Modules.INVENTORY,
    "inventory_item_id"
  )!
  type Row = { variant_id: string; inventory_item_id: string }
  // None of these variants is linked now, so all its rows are unlinked ones.
  const unlinked = (await links.list(
    { variant_id: variants.map(({ id }) => id) },
    { withDeleted: true, order: { deleted_at: "DESC" } }
  )) as Row[]

  if (!unlinked.length) {
    return new Map()
  }

  const itemIds = deduplicate(
    unlinked.map(({ inventory_item_id }) => inventory_item_id)
  )
  const items = new Map(
    (
      await inventoryService.listInventoryItems(
        { id: itemIds },
        { select: ["id", "sku"], take: itemIds.length }
      )
    ).map((item) => [item.id, item])
  )
  const sold = new Set(
    ((await links.list({ inventory_item_id: itemIds })) as Row[]).map(
      ({ inventory_item_id }) => inventory_item_id
    )
  )

  return new Map(
    variants.flatMap(({ id, sku }) => {
      const previous = unlinked.find(
        ({ variant_id, inventory_item_id: itemId }) =>
          variant_id === id &&
          !sold.has(itemId) &&
          items.has(itemId) &&
          (items.get(itemId)!.sku || null) === (sku || null)
      )

      return previous ? [[id, previous.inventory_item_id]] : []
    })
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

    // Pagly: a variant counted again takes up the stock it had
    const itemIds = await getPreviousItemIds(variants, inventoryService, link)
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
