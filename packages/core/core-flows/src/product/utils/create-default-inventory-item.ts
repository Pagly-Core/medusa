import { InventoryTypes } from "@medusajs/framework/types"

/**
 * The variant fields that are carried over to its default inventory item.
 */
type VariantInventoryInput = Pick<
  InventoryTypes.CreateInventoryItemInput,
  | "sku"
  | "origin_country"
  | "mid_code"
  | "material"
  | "weight"
  | "length"
  | "height"
  | "width"
  | "hs_code"
> & {
  title?: string | null
}

// Pagly: the titles the dashboard's create form gives a product's only variant
const DEFAULT_VARIANT_TITLES = ["default variant", "default"]

// Pagly: names the item after its product, so a product in one version does not
// show "Default variant" on inventory screens; a named variant follows it.
const inventoryItemTitle = (
  variantTitle?: string | null,
  productTitle?: string | null
) => {
  const product = productTitle?.trim()
  const variant = variantTitle?.trim()

  if (!product) {
    return variantTitle
  }

  if (
    !variant ||
    DEFAULT_VARIANT_TITLES.includes(variant.toLowerCase()) ||
    variant.toLowerCase() === product.toLowerCase()
  ) {
    return product
  }

  return `${product} · ${variant}`
}

/**
 * Builds the default inventory item for a variant that manages its inventory
 * without any inventory items of its own. Shared by the create and update
 * paths so both produce the same item.
 */
export const createDefaultInventoryItem = (
  variant: VariantInventoryInput,
  // Pagly: the variant's product title, which the item is named after
  productTitle?: string | null
): InventoryTypes.CreateInventoryItemInput => {
  const title = inventoryItemTitle(variant.title, productTitle)

  return {
    sku: variant.sku,
    origin_country: variant.origin_country,
    mid_code: variant.mid_code,
    material: variant.material,
    weight: variant.weight,
    length: variant.length,
    height: variant.height,
    width: variant.width,
    title,
    description: title,
    hs_code: variant.hs_code,
    requires_shipping: true,
  }
}

// Pagly: a variant as the rename check reads it: its title and SKU, its
// product's title and the inventory items linked to it
type NamedVariant = {
  id: string
  title?: string | null
  sku?: string | null
  product?: { title?: string | null } | null
  inventory_items?:
    | {
        inventory?: {
          id: string
          title?: string | null
          description?: string | null
          sku?: string | null
          variants?: { id: string }[] | null
        } | null
      }[]
    | null
}

/**
 * Pagly: the default inventory items to change after variants or their
 * products were renamed, or a variant's SKU changed. An item that still has
 * the name it was given follows the new one, and one that still has its
 * variant's SKU, or none as its variant, follows that; an item the merchant
 * renamed or gave a SKU of its own keeps theirs.
 *
 * Two items can't have one SKU, so an item only takes one that no other item
 * has (`skuHolders`), or that its holder leaves in the same save. The items of
 * a variant made of several, one other variants share and one the save took
 * off its variant keep their SKUs.
 */
export const renameDefaultInventoryItems = (
  before: NamedVariant[],
  after: NamedVariant[],
  skuHolders: { id: string; sku?: string | null }[] = []
): InventoryTypes.UpdateInventoryItemInput[] => {
  const changes = new Map<string, InventoryTypes.UpdateInventoryItemInput>()

  for (const previous of before) {
    const current = after.find((variant) => variant.id === previous.id)

    if (!current) {
      continue
    }

    const oldTitle = inventoryItemTitle(previous.title, previous.product?.title)
    const newTitle = inventoryItemTitle(current.title, current.product?.title)
    const renamed = !!oldTitle && !!newTitle && oldTitle !== newTitle
    const newSku = current.sku || null
    const linked = current.inventory_items?.map(
      ({ inventory }) => inventory?.id
    )
    const followsSku =
      previous.inventory_items?.length === 1 &&
      newSku !== (previous.sku || null)

    for (const { inventory } of previous.inventory_items ?? []) {
      if (!inventory) {
        continue
      }

      const change = {
        ...(renamed &&
          inventory.title === oldTitle && {
            title: newTitle,
            ...(inventory.description === oldTitle && {
              description: newTitle,
            }),
          }),
        ...(followsSku &&
          (linked?.includes(inventory.id) ?? true) &&
          (inventory.variants?.length ?? 1) === 1 &&
          (inventory.sku || null) === (previous.sku || null) && {
            sku: newSku,
          }),
      }

      if (Object.keys(change).length) {
        changes.set(inventory.id, { id: inventory.id, ...change })
      }
    }
  }

  // One item that keeps its SKU can keep another from changing, and so on.
  let blocked: InventoryTypes.UpdateInventoryItemInput | undefined
  do {
    blocked = [...changes.values()].find(
      ({ id, sku }) =>
        sku &&
        skuHolders.some(
          (holder) =>
            holder.sku === sku &&
            holder.id !== id &&
            changes.get(holder.id)?.sku === undefined
        )
    )

    if (blocked) {
      const { sku, ...rest } = blocked

      if (Object.keys(rest).length > 1) {
        changes.set(blocked.id, rest)
      } else {
        changes.delete(blocked.id)
      }
    }
  } while (blocked)

  return [...changes.values()]
}
