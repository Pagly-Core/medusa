import {
  BigNumberInput,
  ConfirmVariantInventoryWorkflowInputDTO,
} from "@medusajs/framework/types"
import {
  BigNumber,
  MathBN,
  MedusaError,
  deepFlatMap,
} from "@medusajs/framework/utils"

/**
 * The order fields required to confirm inventory availability.
 * Use these fields when querying an order to pass to
 * `prepareConfirmInventoryInput`.
 */
export const requiredOrderFieldsForInventoryConfirmation = [
  "id",
  "version",
  "canceled_at",
  "sales_channel_id",
  "items.*",
  "items.variant.manage_inventory",
  "items.variant.allow_backorder",
  "items.variant.inventory_items.inventory_item_id",
  "items.variant.inventory_items.required_quantity",
  "items.variant.inventory_items.inventory.location_levels.stocked_quantity",
  "items.variant.inventory_items.inventory.location_levels.reserved_quantity",
  "items.variant.inventory_items.inventory.location_levels.raw_stocked_quantity",
  "items.variant.inventory_items.inventory.location_levels.raw_reserved_quantity",
  "items.variant.inventory_items.inventory.location_levels.location_id",
  "items.variant.inventory_items.inventory.location_levels.stock_locations.id",
  "items.variant.inventory_items.inventory.location_levels.stock_locations.name",
  "items.variant.inventory_items.inventory.location_levels.stock_locations.sales_channels.id",
  "items.variant.inventory_items.inventory.location_levels.stock_locations.sales_channels.name",
]

/**
 * The variant fields required to confirm inventory availability.
 * Use these fields when querying a variant to pass to
 * `prepareConfirmInventoryInput`.
 */
export const requiredVariantFieldsForInventoryConfirmation = [
  "manage_inventory",
  "allow_backorder",
  "inventory_items.inventory_item_id",
  "inventory_items.required_quantity",
  "inventory_items.inventory.location_levels.stocked_quantity",
  "inventory_items.inventory.location_levels.reserved_quantity",
  "inventory_items.inventory.location_levels.raw_stocked_quantity",
  "inventory_items.inventory.location_levels.raw_reserved_quantity",
  "inventory_items.inventory.location_levels.location_id",
  "inventory_items.inventory.location_levels.stock_locations.id",
  "inventory_items.inventory.location_levels.stock_locations.name",
  "inventory_items.inventory.location_levels.stock_locations.sales_channels.id",
  "inventory_items.inventory.location_levels.stock_locations.sales_channels.name",
]

interface ConfirmInventoryPreparationInput {
  product_variant_inventory_items: {
    variant_id: string
    inventory_item_id: string
    required_quantity: number
  }[]
  items: {
    id?: string
    variant_id?: string | null
    quantity: BigNumberInput
    allow_backorder?: boolean
  }[]
  variants: {
    id: string
    manage_inventory?: boolean
    allow_backorder?: boolean
  }[]
  location_ids: string[]
  stockAvailability: Map<string, Map<string, BigNumberInput>>
  fulfillment_location_ids?: Record<string, string>
}

interface ConfirmInventoryItem {
  id?: string
  inventory_item_id: string
  required_quantity: number
  allow_backorder: boolean
  quantity: BigNumberInput
  location_ids: string[]
}

/**
 * This function prepares the input for the confirm inventory workflow.
 * In essesnce, it maps a list of cart items to a list of inventory items,
 * serving as a bridge between the cart and inventory domains.
 *
 * @throws {MedusaError} INVALID_DATA if any cart item is for a variant that has no inventory items.
 * @throws {MedusaError} INVALID_DATA if any cart item is for a variant with no stock locations in the input.sales_channel_id. An exception is made for variants with allow_backorder set to true.
 *
 * @returns {ConfirmInventoryPreparationInput}
 * A list of inventory items to confirm. Only inventory items for variants with managed inventory are included.
 */
export const prepareConfirmInventoryInput = (data: {
  input: ConfirmVariantInventoryWorkflowInputDTO
  /**
   * Pagly: the stock location each item will be fulfilled from, by item ID
   * (its shipping method's location). Where it has the item's stock, the item
   * is reserved there rather than at the sales channel's first location.
   */
  fulfillment_location_ids?: Record<string, string>
}) => {
  const productVariantInventoryItems = new Map<string, any>()
  const stockLocationIds = new Set<string>()
  const allVariants = new Map<string, any>()
  const mapLocationAvailability = new Map<string, Map<string, BigNumberInput>>()
  const variantsWithLocationForChannel = new Set<string>()
  const variantsWithInventoryItems = new Set<string>()
  let hasManagedInventory = false

  const salesChannelId = data.input.sales_channel_id

  // Variants for which an item explicitly opts into backorder, overriding the
  // variant's own `allow_backorder` setting (e.g. an admin adding an
  // out-of-stock item to a draft order).
  const itemBackorderVariantIds = new Set(
    (data.input.items ?? [])
      .filter((item) => item.allow_backorder && item.variant_id)
      .map((item) => item.variant_id as string)
  )

  const items = withUpdatedQuantities(data.input)

  deepFlatMap(
    data.input,
    "variants.inventory_items.inventory.location_levels.stock_locations.sales_channels",
    ({
      variants,
      inventory_items,
      location_levels,
      stock_locations,
      sales_channels,
    }) => {
      if (!variants) {
        return
      }

      if (salesChannelId && sales_channels?.id === salesChannelId) {
        variantsWithLocationForChannel.add(variants.id)
      }

      if (location_levels && inventory_items) {
        const availability = MathBN.sub(
          location_levels.raw_stocked_quantity ??
            location_levels.stocked_quantity ??
            0,
          location_levels.raw_reserved_quantity ??
            location_levels.reserved_quantity ??
            0
        )

        if (!mapLocationAvailability.has(location_levels.location_id)) {
          mapLocationAvailability.set(location_levels.location_id, new Map())
        }

        const locationMap = mapLocationAvailability.get(
          location_levels.location_id
        )!
        locationMap.set(
          inventory_items.inventory_item_id,
          new BigNumber(availability)
        )
      }

      if (stock_locations && sales_channels?.id === salesChannelId) {
        stockLocationIds.add(stock_locations.id)
      }

      if (inventory_items) {
        variantsWithInventoryItems.add(variants.id)

        const inventoryItemId = inventory_items.inventory_item_id
        const mapKey = `${inventoryItemId}-${inventory_items.variant_id}`

        if (!productVariantInventoryItems.has(mapKey)) {
          productVariantInventoryItems.set(mapKey, {
            variant_id: inventory_items.variant_id,
            inventory_item_id: inventoryItemId,
            required_quantity: inventory_items.required_quantity,
          })
        }
      }

      if (!allVariants.has(variants.id)) {
        if (!hasManagedInventory && variants.manage_inventory) {
          hasManagedInventory = true
        }

        allVariants.set(variants.id, {
          id: variants.id,
          manage_inventory: variants.manage_inventory,
          allow_backorder: variants.allow_backorder,
        })
      }
    }
  )

  if (!hasManagedInventory) {
    return { items: [] }
  }

  if (salesChannelId) {
    for (const variant of allVariants.values()) {
      if (
        variant.manage_inventory &&
        !variantsWithLocationForChannel.has(variant.id) &&
        !variant.allow_backorder &&
        !itemBackorderVariantIds.has(variant.id)
      ) {
        if (!variantsWithInventoryItems.has(variant.id)) {
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            `Variant ${variant.id} does not have any inventory items associated with it.`
          )
        }

        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Sales channel ${salesChannelId} is not associated with any stock location for variant ${variant.id}.`
        )
      }
    }
  }

  const input: ConfirmInventoryPreparationInput = {
    product_variant_inventory_items: Array.from(
      productVariantInventoryItems.values()
    ),
    location_ids: Array.from(stockLocationIds),
    stockAvailability: mapLocationAvailability,
    items,
    variants: Array.from(allVariants.values()),
    fulfillment_location_ids: data.fulfillment_location_ids,
  }

  const asTheyCome = formatInventoryInput(input)
  if (asTheyCome.fits || items.length < 2) {
    return { items: asTheyCome.items }
  }

  // Pagly: a location is asked for all its lines together, so which one goes
  // first can decide whether the rest fit. As they come when none does better.
  const inAnotherOrder = inOtherOrders(input)
    .map((items) => formatInventoryInput({ ...input, items }))
    .find(({ fits }) => fits)

  return { items: (inAnotherOrder ?? asTheyCome).items }
}

/**
 * Pagly: the items with the quantities of `itemsToUpdate`. Each update is of one
 * item: the one with its ID, or else the variant's next that has none yet.
 */
const withUpdatedQuantities = ({
  items,
  itemsToUpdate,
}: ConfirmVariantInventoryWorkflowInputDTO) => {
  const updated = [...(items ?? [])]
  const pending = new Set(updated.keys())

  for (const updateItem of itemsToUpdate ?? []) {
    const update: { id?: string; variant_id?: string; quantity?: any } =
      "data" in updateItem ? updateItem.data : updateItem
    const indexes = Array.from(pending)
    const index =
      indexes.find((i) => !!update.id && updated[i].id === update.id) ??
      indexes.find((i) => updated[i].variant_id === update.variant_id)

    if (index !== undefined && update.quantity) {
      updated[index] = { ...updated[index], quantity: update.quantity }
      pending.delete(index)
    }
  }

  return updated
}

/**
 * Pagly: the lines that need the stock, from the largest and from the smallest,
 * and then those that can be sold without it.
 */
const inOtherOrders = ({
  items,
  variants,
  product_variant_inventory_items,
}: ConfirmInventoryPreparationInput) => {
  const lines = items.map((item) => ({
    item,
    isBackordered:
      !!item.allow_backorder ||
      variants.some((v) => v.id === item.variant_id && v.allow_backorder),
    needed: MathBN.mult(
      item.quantity,
      MathBN.max(
        0,
        ...product_variant_inventory_items
          .filter((i) => i.variant_id === item.variant_id)
          .map((i) => i.required_quantity)
      )
    ),
  }))

  return [-1, 1].map((bySize) =>
    [...lines]
      .sort(
        (a, b) =>
          Number(a.isBackordered) - Number(b.isBackordered) ||
          bySize * MathBN.sub(a.needed, b.needed).toNumber()
      )
      .map(({ item }) => item)
  )
}

const formatInventoryInput = ({
  product_variant_inventory_items,
  location_ids,
  items,
  stockAvailability,
  variants,
  fulfillment_location_ids,
}: ConfirmInventoryPreparationInput): {
  items: ConfirmInventoryItem[]
  /** Pagly: whether every line that needs the stock has a location with it. */
  fits: boolean
} => {
  if (!product_variant_inventory_items.length) {
    return { items: [], fits: true }
  }

  const variantsMap = new Map<
    string,
    ConfirmInventoryPreparationInput["variants"][0]
  >(variants.map((v) => [v.id, v]))

  const itemsToConfirm: ConfirmInventoryItem[] = []
  let fits = true
  // Pagly: what the earlier lines of this batch reserve, by
  // `${location_id}:${inventory_item_id}`. The inventory module adds up what a
  // location is asked for, so its availability for a line is what it has left
  // after them.
  const taken = new Map<string, BigNumberInput>()
  const remainingAt = (locationId: string, inventoryItemId: string) =>
    MathBN.sub(
      stockAvailability.get(locationId)?.get(inventoryItemId) ?? 0,
      taken.get(`${locationId}:${inventoryItemId}`) ?? 0
    )

  items.forEach((item) => {
    const variant = variantsMap.get(item.variant_id!)

    if (!variant?.manage_inventory) {
      return
    }

    const variantInventoryItems = product_variant_inventory_items.filter(
      (i) => i.variant_id === item.variant_id
    )

    if (!variantInventoryItems.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Variant ${item.variant_id} does not have any inventory items associated with it.`
      )
    }

    // Pagly: the reservation goes to the first location, so the line's own
    // fulfillment location goes first when what it has left holds enough of
    // every inventory item the variant needs: the preference never splits a
    // kit's parts. Otherwise (and for backordered lines) the order stays
    // upstream's.
    const fulfillmentLocationId = item.id
      ? fulfillment_location_ids?.[item.id]
      : undefined
    const reserveAtFulfillmentLocation =
      !!fulfillmentLocationId &&
      location_ids.includes(fulfillmentLocationId) &&
      variantInventoryItems.every((variantInventoryItem) =>
        MathBN.gte(
          remainingAt(
            fulfillmentLocationId,
            variantInventoryItem.inventory_item_id
          ),
          MathBN.mult(variantInventoryItem.required_quantity, item.quantity)
        )
      )
    const fulfillmentLocationFirst = (locationIds: string[]) =>
      reserveAtFulfillmentLocation
        ? [
            fulfillmentLocationId!,
            ...locationIds.filter((id) => id !== fulfillmentLocationId),
          ]
        : locationIds

    variantInventoryItems.forEach((variantInventoryItem) => {
      const requiredQuantity = MathBN.mult(
        variantInventoryItem.required_quantity,
        item.quantity
      )

      // Pagly: what each location has left after the batch's earlier lines.
      const locationsWithAvailability = location_ids.filter((locId) =>
        MathBN.gte(
          remainingAt(locId, variantInventoryItem.inventory_item_id),
          requiredQuantity
        )
      )

      const locationsWithLevel = location_ids.filter((locId) =>
        stockAvailability
          .get(locId)
          ?.has(variantInventoryItem.inventory_item_id)
      )

      const itemLocationIds = locationsWithAvailability.length
        ? fulfillmentLocationFirst(locationsWithAvailability)
        : locationsWithLevel.length
        ? locationsWithLevel
        : location_ids

      // Pagly: the reservation goes to the first location; later lines see it.
      if (itemLocationIds.length) {
        const key = `${itemLocationIds[0]}:${variantInventoryItem.inventory_item_id}`
        taken.set(key, MathBN.add(taken.get(key) ?? 0, requiredQuantity))
      }

      const allowBackorder = !!variant.allow_backorder || !!item.allow_backorder
      fits &&= allowBackorder || !!locationsWithAvailability.length

      itemsToConfirm.push({
        id: item.id,
        inventory_item_id: variantInventoryItem.inventory_item_id,
        required_quantity: variantInventoryItem.required_quantity,
        allow_backorder: allowBackorder,
        quantity: item.quantity,
        location_ids: itemLocationIds,
      })
    })
  })

  return { items: itemsToConfirm, fits }
}
