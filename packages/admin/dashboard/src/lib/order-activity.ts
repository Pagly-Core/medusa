import type { HttpTypes } from "@medusajs/types"
import type { ComponentType } from "react"

/**
 * Pagly: where @pagly/storefront registers how the order's Actividad draws
 * the order changes it records itself (`update_order` changes whose
 * details' `type` is the plugin's own, such as "delivery_slot"), on
 * globalThis, keyed by that type.
 */
export const ORDER_ACTIVITY_KEY = "__paglyOrderActivity"

export type OrderActivityTitle = ComponentType<{ previous: unknown; next: unknown }>

export type PluginActivity = {
  id: string
  Title: OrderActivityTitle
  previous: unknown
  next: unknown
  created_at: string | Date
  created_by: string | null
}

/** The `update_order` types core draws itself; a plugin never redraws them. */
const CORE_TYPES = new Set(["shipping_address", "billing_address", "email", "metadata", "locale"])

const registered = () =>
  ((globalThis as Record<string, unknown>)[ORDER_ACTIVITY_KEY] as Record<string, OrderActivityTitle> | undefined) ?? {}

/**
 * The order's confirmed `update_order` changes of a type the plugin registered, each
 * with how to draw it. Every other change keeps out, as before.
 */
export const pluginOrderActivity = (changes: HttpTypes.AdminOrderChange[]): PluginActivity[] => {
  const titles = registered()

  return changes.flatMap((change) => {
    const details = change.actions?.[0]?.details as { type?: unknown; old?: unknown; new?: unknown } | undefined
    const type = typeof details?.type === "string" ? details.type : null
    const Title = type && !CORE_TYPES.has(type) && Object.prototype.hasOwnProperty.call(titles, type) ? titles[type] : null

    // Only a change that took effect: never a pending, declined or canceled one.
    return change.change_type === "update_order" && change.status === "confirmed" && Title
      ? [
          {
            id: change.id,
            Title,
            previous: details?.old,
            next: details?.new,
            created_at: change.created_at,
            created_by: change.created_by ?? null,
          },
        ]
      : []
  })
}
