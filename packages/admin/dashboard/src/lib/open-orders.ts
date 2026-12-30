/**
 * Pagly: where @pagly/storefront registers the hook that says what is left
 * to do of the store's open orders, on globalThis, as it registers its order
 * list hook. The plugin knows what core doesn't: an order held until it is
 * paid, a preorder still to come. Home and the side menu count with the same.
 */
export const OPEN_ORDERS_HOOK_KEY = "__paglyUseOpenOrders"

export type OpenOrders = {
  /** The ids of the orders to prepare. */
  prepare: string[]
  /** The ids of those held until they are paid: no sale yet. */
  waiting_for_payment: string[]
}

type UseOpenOrders = (enabled: boolean) => OpenOrders | null | undefined

/**
 * Null while the plugin's answer loads. Undefined with no registered hook,
 * or when the plugin can't say: the page counts from the orders it read. The
 * plugin registers it as its admin loads, before the dashboard renders, so
 * every render calls the same hook. `enabled: false` asks nothing.
 */
export const useOpenOrders: UseOpenOrders = (enabled) =>
  (
    (globalThis as Record<string, unknown>)[OPEN_ORDERS_HOOK_KEY] as
      | UseOpenOrders
      | undefined
  )?.(enabled)
