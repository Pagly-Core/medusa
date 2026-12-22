import type { AdminFulfillmentLabel, AdminOrder } from "@medusajs/types"

import type {
  ExtendedOrder,
  ExtendedOrderFulfillment,
} from "../routes/orders/order-detail/constants"

/**
 * Pagly: what the plugin part in `order.fulfillment` receives. It takes the
 * place of core's preparation form inside the same modal, which it can't
 * reach, and draws the modal's header itself. It has the focus from the start
 * (its own field with `autoFocus`, if any), so a scan is never lost to the
 * X. Leaving it, in any way, reads the order, its reservations and the stock
 * again. It may be a `lazy` component.
 */
export type OrderFulfillmentPartProps = {
  /**
   * The order as core's form gets it: its lines, shipping methods and
   * address. It is read again before the part is drawn, and may change while
   * it is open: a label bought earlier can land then, and arrives here as a
   * new order. Read it from here each time; a copy kept in state goes old.
   */
  order: AdminOrder & { no_notification?: boolean }
  /** Whether to prepare the lines that ship, or the ones that don't. The same until it is left. */
  requiresShipping: boolean
  /**
   * Leaves as the modal's X does: asks first while there is unsaved work.
   * Like `done`, it moves nobody once the part was left another way.
   */
  close: () => void
  /**
   * Leaves once the order is prepared: never asks. The part says it went
   * well. When it was left meanwhile, it only reads the order again.
   */
  done: () => void
  /**
   * Puts core's own form in the part's place, asking first while there is
   * unsaved work. A callback, not a React hook.
   */
  useCoreForm: () => void
  /** Whether closing now would lose work. The last call counts, at once. */
  setUnsaved: (unsaved: boolean) => void
}

/**
 * Pagly: what the plugin part in `order.shipment.print` receives, once per
 * shipment that has something to print. It takes the place of the links that
 * open each label in a new tab.
 */
export type OrderShipmentPrintPartProps = {
  /** The order as its page reads it. */
  order: ExtendedOrder
  fulfillment: ExtendedOrderFulfillment
  /**
   * The shipment's labels with something to print, never empty. Each
   * `label_url` is whole: one the backend keeps by its path has the
   * backend's address before it (`fulfillment.labels` has them as stored).
   */
  labels: AdminFulfillmentLabel[]
}
