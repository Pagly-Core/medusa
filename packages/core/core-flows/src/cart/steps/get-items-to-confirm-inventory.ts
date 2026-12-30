import type {
  BigNumberInput,
  ConfirmVariantInventoryWorkflowInputDTO,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

type Variant = ConfirmVariantInventoryWorkflowInputDTO["variants"][0] & {
  allow_backorder?: boolean
}

type CartLine = {
  id?: string
  variant_id?: string | null
  quantity: BigNumberInput
}

/**
 * The lines of a cart whose stock is to be confirmed.
 */
export type GetItemsToConfirmInventoryStepInput = {
  /**
   * The lines that ask for more: new, or with a higher quantity. Each with the
   * quantity it will have.
   */
  items: CartLine[]
  /**
   * The variants of those lines, with the stock of their inventory items.
   */
  variants?: Variant[]
} & (
  | {
      /**
       * The cart's other lines, as they will be. Leave out the removed ones.
       */
      other_items: CartLine[]
      cart_id?: undefined
    }
  | {
      /**
       * The cart to retrieve the other lines of, when they stay as they are.
       */
      cart_id: string
      other_items?: undefined
    }
)

export const getItemsToConfirmInventoryStepId =
  "get-items-to-confirm-inventory-step"
/**
 * Pagly: a cart reserves nothing until its checkout, so a line that asks for
 * more has to leave room for the cart's other lines that take from the same
 * stock: another line of its variant, or a kit that has it as a part. This step
 * retrieves both, as input for `confirmVariantInventoryWorkflow`. The others are
 * there only for the inventory items they share: what else they need isn't being
 * asked for. Without lines that ask for more there is nothing to confirm.
 */
export const getItemsToConfirmInventoryStep = createStep(
  getItemsToConfirmInventoryStepId,
  async (
    {
      items,
      variants,
      other_items,
      cart_id,
    }: GetItemsToConfirmInventoryStepInput,
    { container }
  ) => {
    const askingIds = new Set(items.map(({ variant_id }) => variant_id))
    const asking = (variants ?? []).filter(({ id }) => askingIds.has(id))

    // What is asked of the stock, by inventory item.
    const inventories = new Map<string, any>(
      asking
        .filter((v) => v.manage_inventory && !v.allow_backorder)
        .flatMap((v) => v.inventory_items ?? [])
        .map((i) => [i.inventory_item_id, i.inventory])
    )
    if (!inventories.size) {
      return new StepResponse({ items, variants: asking })
    }

    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const getOtherLines = async (): Promise<CartLine[]> => {
      const { data } = await query.graph({
        entity: "cart",
        fields: ["id", "items.id", "items.variant_id", "items.quantity"],
        filters: { id: cart_id },
      })
      const ids = new Set(items.map(({ id }) => id))

      return ((data[0]?.items ?? []) as CartLine[]).filter(
        ({ id }) => !ids.has(id)
      )
    }

    const others = (other_items ?? (await getOtherLines())).filter(
      ({ variant_id }) => !!variant_id
    )

    const otherVariantIds = new Set(
      others
        .map(({ variant_id }) => variant_id!)
        .filter((id) => !askingIds.has(id))
    )
    const { data: otherVariants } = otherVariantIds.size
      ? await query.graph({
          entity: "variants",
          fields: [
            "id",
            "manage_inventory",
            "allow_backorder",
            "inventory_items.variant_id",
            "inventory_items.inventory_item_id",
            "inventory_items.required_quantity",
          ],
          filters: { id: Array.from(otherVariantIds) },
        })
      : { data: [] }

    const sharing = (otherVariants as unknown as Variant[])
      .filter((v) => v.manage_inventory && !v.allow_backorder)
      .map((v) => ({
        ...v,
        inventory_items: (v.inventory_items ?? [])
          .filter((i) => inventories.has(i.inventory_item_id))
          .map((i) => ({
            ...i,
            inventory: inventories.get(i.inventory_item_id),
          })),
      }))
      .filter((v) => v.inventory_items.length)

    const allVariants = [...asking, ...sharing]
    const variantIds = new Set(allVariants.map(({ id }) => id))

    return new StepResponse({
      items: [
        ...items,
        ...others.filter(({ variant_id }) => variantIds.has(variant_id!)),
      ],
      variants: allVariants,
    })
  }
)
