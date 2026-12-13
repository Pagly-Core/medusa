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

export const pluginOrderActivity = (_changes: HttpTypes.AdminOrderChange[]): PluginActivity[] => []
