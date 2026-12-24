import { BigNumberInput, OrderChangeActionDTO } from "@medusajs/framework/types"
import {
  ChangeActionType,
  ContainerRegistrationKeys,
  MathBN,
  MedusaError,
} from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import {
  prepareConfirmInventoryInput,
  requiredVariantFieldsForInventoryConfirmation,
} from "../../cart/utils/prepare-confirm-inventory-input"

type OutboundItem = {
  id?: string
  variant_id?: string | null
  quantity: BigNumberInput
  allow_backorder?: boolean
}

export type ValidateOutboundStockStepInput = {
  /** The exchange's or claim's change. What it adds already counts. */
  order_change_id: string
  /** What is being added to it. */
  added?: Omit<OutboundItem, "id">[]
  /** The action whose quantity changes, and to how many. */
  updated?: { action_id: string; quantity?: BigNumberInput | null }
}

/** Pagly: whether what goes out has a shipping method. The return's has its id. */
const hasOutboundShipping = (
  actions: Pick<OrderChangeActionDTO, "action" | "return_id">[]
) =>
  actions.some(
    ({ action, return_id }) =>
      action === ChangeActionType.SHIPPING_ADD && !return_id
  )

/**
 * Pagly: the order lines are given a location in: a large one finds fewer that
 * hold it, so it chooses first. With a shipping method they stay as they come.
 */
export function inReservationOrder<T extends OutboundItem>(
  items: T[],
  actions: Pick<OrderChangeActionDTO, "action" | "return_id">[]
): T[] {
  return hasOutboundShipping(actions) ? items : largestFirst(items)
}

function largestFirst<T extends OutboundItem>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const larger = MathBN.sub(b.quantity, a.quantity).toNumber()
    return larger || (a.id ?? "~").localeCompare(b.id ?? "~")
  })
}

/**
 * Pagly: a line is reserved whole in one location, since its preparation leaves
 * from one, so an exchange or claim takes only what one location has free. Says
 * which product is short, and what is free where.
 */
export function throwIfNotFreeInOneLocation({
  sales_channel_id,
  variants,
  items,
}: {
  sales_channel_id: string
  variants: any[]
  items: OutboundItem[]
}) {
  // As the confirmation reserves them: each at the first of its locations.
  const lines = largestFirst(items).map((item, i) => ({ ...item, id: `${i}` }))
  const { items: planned } = prepareConfirmInventoryInput({
    input: { sales_channel_id, variants, items: lines } as any,
  })

  const locations = new Map<string, string>()
  const free = new Map<string, BigNumberInput>()
  const keyOf = (locationId: string, inventoryItemId: string) =>
    `${locationId}:${inventoryItemId}`

  for (const variant of variants) {
    for (const { inventory_item_id, inventory } of variant.inventory_items ??
      []) {
      for (const level of inventory?.location_levels ?? []) {
        const location = level.stock_locations?.[0]
        if (
          location?.sales_channels?.some(({ id }) => id === sales_channel_id)
        ) {
          locations.set(level.location_id, location.name)
          free.set(
            keyOf(level.location_id, inventory_item_id),
            MathBN.sub(
              level.raw_stocked_quantity ?? level.stocked_quantity ?? 0,
              level.raw_reserved_quantity ?? level.reserved_quantity ?? 0
            )
          )
        }
      }
    }
  }

  for (const line of planned) {
    const { inventory_item_id, required_quantity, location_ids } = line
    const key = keyOf(location_ids[0], inventory_item_id)
    const left = MathBN.sub(
      free.get(key) ?? 0,
      MathBN.mult(line.quantity, required_quantity)
    )

    if (MathBN.lt(left, 0) && !line.allow_backorder) {
      const { variant_id } = lines.find(({ id }) => id === line.id)!
      const variant = variants.find(({ id }) => id === variant_id)
      const freeByLocation = Array.from(locations)
        .filter(([id]) => free.has(keyOf(id, inventory_item_id)))
        .map(([id, name]) => {
          const units = MathBN.div(
            MathBN.max(free.get(keyOf(id, inventory_item_id))!, 0),
            required_quantity
          )
          return `${Math.floor(units.toNumber())} free at ${name}`
        })

      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Not enough stock of "${variant?.product?.title} (${
          variant?.title
        })" in one location: ${MathBN.convert(line.quantity)} needed, ${
          freeByLocation.join(", ") || "none free"
        }`,
        MedusaError.Codes.INSUFFICIENT_INVENTORY
      )
    }

    free.set(key, left)
  }
}

export const validateOutboundStockStepId = "validate-outbound-stock"
/**
 * Pagly: refuses what an exchange or claim sends when no location has it, as
 * soon as it is added and not only once it is confirmed. With a shipping method
 * only the confirmation's own reservation refuses.
 */
export const validateOutboundStockStep = createStep(
  validateOutboundStockStepId,
  async (
    { order_change_id, added = [], updated }: ValidateOutboundStockStepInput,
    { container }
  ) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const {
      data: [change],
    } = await query.graph({
      entity: "order_change",
      fields: ["id", "order_id", "actions.*"],
      filters: { id: order_change_id },
    })

    if (hasOutboundShipping(change.actions)) {
      return new StepResponse(void 0)
    }

    const actions = (change.actions as OrderChangeActionDTO[]).filter(
      ({ action }) => action === ChangeActionType.ITEM_ADD
    )
    if (!actions.length && !added.length) {
      return new StepResponse(void 0)
    }

    // Fewer than before, or only another price, is always taken.
    const current = actions.find(({ id }) => id === updated?.action_id)
    const grows =
      !!updated?.quantity &&
      MathBN.gt(updated.quantity, (current?.details?.quantity as any) ?? 0)
    if (updated && !grows) {
      return new StepResponse(void 0)
    }

    const {
      data: [order],
    } = await query.graph({
      entity: "order",
      fields: ["id", "sales_channel_id"],
      filters: { id: change.order_id },
    })
    const { data: lineItems } = await query.graph({
      entity: "order_line_item",
      fields: ["id", "variant_id"],
      filters: { id: actions.map(({ details }) => details!.reference_id) },
    })

    const items: OutboundItem[] = [
      ...actions.map(({ id, details }) => ({
        id: details!.reference_id as string,
        variant_id: lineItems.find(({ id }) => id === details!.reference_id)
          ?.variant_id,
        quantity: ((updated?.action_id === id && updated.quantity) ||
          details!.quantity) as BigNumberInput,
        allow_backorder: !!details!.allow_backorder,
      })),
      ...added,
    ].filter(({ variant_id }) => !!variant_id)

    // Without a channel no location is the order's to sell from.
    if (!items.length || !order.sales_channel_id) {
      return new StepResponse(void 0)
    }

    const { data: variants } = await query.graph({
      entity: "variants",
      fields: [
        "id",
        "title",
        "product.title",
        "inventory_items.variant_id",
        ...requiredVariantFieldsForInventoryConfirmation,
      ],
      filters: { id: items.map(({ variant_id }) => variant_id as string) },
    })

    throwIfNotFreeInOneLocation({
      sales_channel_id: order.sales_channel_id,
      variants,
      items,
    })

    return new StepResponse(void 0)
  }
)
