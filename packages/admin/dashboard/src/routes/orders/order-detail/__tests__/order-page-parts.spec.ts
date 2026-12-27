import { describe, expect, it } from "vitest"

import { INJECTION_ZONES } from "../../../../../../admin-shared/src/extensions/widgets/constants"
import en from "../../../../i18n/translations/en.json"
import es from "../../../../i18n/translations/es.json"

// Pagly: the places on the order page a plugin part goes (see the order
// page redesign). Each is a registry: a part names its place, the page never
// names a plugin.
const ORDER_PART_ZONES = [
  "order.details.next",
  "order.details.line",
  "order.details.shipping",
  "order.details.payment",
  "order.details.customer",
  "order.details.discount",
  "order.details.side",
]

// Parts that take the place of something core draws: the preparation form, the
// links that print a shipment's labels, the return form, and the return and
// exchange cards.
const ORDER_REPLACING_ZONES = [
  "order.fulfillment",
  "order.shipment.print",
  "order.reversal",
  "order.reversals",
]

const NEW_KEYS = [
  "orders.headerMeta",
  "orders.nextStep.prepare.title",
  "orders.nextStep.prepare.detail_one",
  "orders.nextStep.prepare.detail_other",
  "orders.nextStep.prepare.action",
  "orders.nextStep.shipped.title",
  "orders.nextStep.shipped.detail",
  "orders.nextStep.shipped.action",
  "orders.nextStep.unpaid.title",
  "orders.nextStep.unpaid.detail",
  "orders.nextStep.receive.title",
  "orders.nextStep.receive.detail",
  "orders.products.title",
  "orders.lineState.toPrepare",
  "orders.lineState.prepared",
  "orders.lineState.partlyShipped",
  "orders.lineState.shipped",
  "orders.lineState.shippedIn",
  "orders.lineState.delivered",
  "orders.lineState.returnRequested",
  "orders.lineState.returned",
  "orders.lineState.partlyReturned",
  "orders.lineState.partlyReturning",
  "orders.lineState.onItsWayBack",
  "orders.reversal.create",
  "orders.reversal.nothingSent",
  "orders.reversal.nothingLeft",
  "orders.actions.more",
  "orders.actions.moreShort",
  "orders.actions.transfer",
  "orders.actions.cancelOrder",
  "orders.actions.goBack",
  "orders.actions.instead.refundOrCancel",
  "orders.actions.instead.refund",
  "orders.actions.instead.cancel",
  "orders.actions.off.nothingPaid",
  "orders.actions.off.allRefunded",
  "orders.actions.off.open.edit",
  "orders.actions.off.open.return",
  "orders.actions.off.open.exchange",
  "orders.actions.off.open.claim",
  "orders.actions.off.open.transfer",
  "orders.actions.off.open.other",
  "orders.actions.off.prepared",
  "orders.actions.off.sent",
  "orders.actions.off.completed",
  "orders.payment.refundAction",
  "orders.fulfillment.cancelAction",
  "orders.fulfillment.fulfillUnshipped",
  "orders.creditLines.give",
  "orders.creditLines.giveAmount",
  "orders.summary.subtotal",
  "orders.summary.discount",
  "orders.summary.discountNamed",
  "orders.summary.shipping",
  "orders.summary.total",
  "orders.summary.tax",
  "orders.summary.taxIncluded",
  "orders.summary.paid",
  "orders.summary.pending",
  "orders.summary.toCapture",
  "orders.shipping.title",
  "orders.shipping.guide",
  "orders.shipping.printLabel",
  "orders.shipping.shipmentOf",
  "orders.payment.manualProvider",
  "orders.customer.shippingAddress",
  "orders.customer.billing",
  "orders.customer.billingSameAsShipping",
]

const read = (catalog: Record<string, any>, key: string) =>
  key.split(".").reduce<any>((node, part) => node?.[part], catalog)

describe("order page parts", () => {
  it("lets plugins place parts in the seven order page zones", () => {
    for (const zone of ORDER_PART_ZONES) {
      expect(INJECTION_ZONES, zone).toContain(zone)
    }
  })

  it("lets a plugin replace what core draws to prepare, print, return and exchange", () => {
    for (const zone of ORDER_REPLACING_ZONES) {
      expect(INJECTION_ZONES, zone).toContain(zone)
    }
  })

  it("has every new order page string in English and Spanish", () => {
    for (const key of NEW_KEYS) {
      expect(typeof read(en, key), `en ${key}`).toBe("string")
      expect(typeof read(es, key), `es ${key}`).toBe("string")
    }
  })

  it("says Pagly's words for the states in Spanish", () => {
    expect(read(es, "orders.lineState.toPrepare")).toBe("Por preparar")
    expect(read(es, "orders.products.title")).toBe("Productos")
    expect(read(es, "orders.shipping.title")).toBe("Envío")
    expect(read(es, "orders.payment.manualProvider")).toBe("Pago manual")
    expect(read(es, "orders.reversal.create")).toBe("Devolver o cambiar")
    // An action is named by what it does and to what (testers, 2026-12-27).
    expect(read(es, "orders.payment.refundAction")).toBe("Reembolsar")
    expect(read(es, "orders.payment.refundAmount")).toBe(
      "Reembolsar {{ amount }}"
    )
    expect(read(es, "orders.payment.refund")).toBe("Reembolso")
    expect(read(es, "orders.actions.cancelOrder")).toBe("Cancelar pedido")
    expect(read(es, "orders.fulfillment.cancelAction")).toBe(
      "Cancelar preparación"
    )
    expect(read(es, "orders.actions.transfer")).toBe("Pasar a otro cliente")
    expect(read(es, "orders.lineState.partlyReturned")).toBe(
      "{{done}} de {{total}} devueltas"
    )
    expect(read(es, "orders.lineState.onItsWayBack")).toBe("{{n}} en camino")
  })
})
