import type { AdminFulfillmentLabel, AdminOrder } from "@medusajs/types"
import type { ReactNode } from "react"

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

/**
 * Pagly: what the plugin part in `order.reversal` receives: one screen for
 * what comes back from an order and what goes out in its place. It fills the
 * modal at `/orders/:id/reversal`, which it can't reach, and draws the
 * modal's header itself. While a plugin fills it, "Return or exchange" takes
 * the place of "Create return" in the order's menu. It has the focus from the
 * start (its own field with `autoFocus`, if any). Leaving it, in any way,
 * reads the order, its returns, its exchanges and the stock again. It may be
 * a `lazy` component. One that breaks leaves core's return form within reach.
 */
export type OrderReversalPartProps = {
  /**
   * The order as its page has it, so the part is drawn at once: it may be old,
   * and what can come back is for the server to say. A newer one arrives here
   * as a new order; a copy kept in state goes old.
   */
  order: ExtendedOrder
  /** `?request=`: the shopper's request it opens from. The same until it is left. */
  requestId?: string
  /** `?reversal=`: the reversal it opens (to edit or to receive). The same until it is left. */
  reversalId?: string
  /**
   * Leaves as the modal's X does: asks first while there is unsaved work.
   * Like `done`, it moves nobody once the part was left another way.
   */
  close: () => void
  /**
   * Leaves for the order once it is saved: never asks. The part says it went
   * well. When it was left meanwhile, it only reads the order again.
   */
  done: () => void
  /** Whether closing now would lose work. The last call counts, at once. */
  setUnsaved: (unsaved: boolean) => void
}

/**
 * Pagly: what the plugin part in `order.reversals` receives, once per order
 * page. It draws where each return and exchange of the order stands, as rows
 * of the card under the order's steps (a line goes between two children of
 * its fragment; it draws no card of its own), or nothing when there are none.
 * While it is there, core draws neither its step to receive a return nor the
 * return and exchange lines under each product. Claims, their returns
 * included, and a change left half made in core's forms are still core's. A
 * canceled order doesn't draw it. One that breaks gives core's own back.
 */
export type OrderReversalsPartProps = {
  /** The order as its page reads it. */
  order: ExtendedOrder
}

/**
 * Pagly: what the plugin part in `order.unpaid` receives: the order's step
 * while a payment is owed, inside the page's progress card. It draws its own
 * box. One that breaks leaves core's.
 */
export type OrderUnpaidPartProps = {
  /** The order as its page reads it. */
  order: AdminOrder
  /** What is owed, in the order's currency. */
  owed: number
  /**
   * Core's "Mark as paid": asks first, then records it and says so. `note`
   * is said after the question.
   */
  markAsPaid: (note?: string) => Promise<void>
  /** Core's own step, for when the part has nothing to add. */
  children: ReactNode
}
