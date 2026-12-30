import { transform } from "@medusajs/framework/workflows-sdk"
import { useRemoteQueryStep } from "../../common"
import { updateInventoryItemsStep } from "../../inventory/steps/update-inventory-items"
import { renameDefaultInventoryItems } from "./create-default-inventory-item"

type VariantsBefore = Parameters<typeof renameDefaultInventoryItems>[0]

/**
 * Pagly: the steps that rename the default inventory items of variants that
 * were renamed, themselves or their products, and give them their variants'
 * new SKUs. `variantsBefore` are the variants as they were.
 */
export const followVariantNames = (
  variantsBefore: VariantsBefore | undefined
) => {
  const variantIds = transform({ variantsBefore }, ({ variantsBefore }) =>
    variantsBefore!.map((variant) => variant.id)
  )

  const variantsAfter = useRemoteQueryStep({
    entry_point: "product_variant",
    fields: [
      "id",
      "title",
      "sku",
      "product.title",
      "inventory_items.inventory.id",
    ],
    variables: { filters: { id: variantIds } },
  }).config({ name: "get-variant-names-after-update" })

  const newSkus = transform(
    { variantsBefore, variantsAfter },
    ({ variantsBefore, variantsAfter }) => {
      const before = new Map(variantsBefore!.map(({ id, sku }) => [id, sku]))

      return variantsAfter
        .filter(({ id, sku }) => sku && sku !== before.get(id))
        .map(({ sku }) => sku)
    }
  )

  const itemsWithThem = useRemoteQueryStep({
    entry_point: "inventory_items",
    fields: ["id", "sku"],
    variables: { filters: { sku: newSkus } },
  }).config({ name: "get-inventory-items-with-new-skus" })

  const changes = transform(
    { variantsBefore, variantsAfter, itemsWithThem },
    (data) =>
      renameDefaultInventoryItems(
        data.variantsBefore!,
        data.variantsAfter,
        data.itemsWithThem
      )
  )

  // A SKU that moves from one item to another is let go before it is taken.
  const letGo = transform({ changes, itemsWithThem }, (data) =>
    data.itemsWithThem
      .filter(({ id }) =>
        data.changes.some((change) => change.id === id && "sku" in change)
      )
      .map(({ id }) => ({ id, sku: null }))
  )

  // Never undone: the undo of the variants can be refused or leave them as the
  // save set them, and an item that went back alone would no longer be theirs.
  updateInventoryItemsStep(letGo).config({
    name: "let-go-of-inventory-item-skus",
    noCompensation: true,
  })

  updateInventoryItemsStep(changes).config({
    name: "rename-default-inventory-items",
    noCompensation: true,
  })
}
