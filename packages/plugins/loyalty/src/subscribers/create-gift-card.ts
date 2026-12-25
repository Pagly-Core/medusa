import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";
import { MedusaContainer } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  MathBN,
  Modules,
  OrderEditWorkflowEvents,
  OrderWorkflowEvents,
} from "@medusajs/framework/utils";

import { isOrderPaid } from "../utils/order-paid";
import { createGiftCardsWorkflow } from "../workflows/gift-cards/workflows/create-gift-cards";

// The modules' own events, the only ones every payment ends in: a charge that
// is authorized after the order was placed, money that came in (a capture, or
// one marked as paid by hand), and a credit given on the order.
const PAYMENT_CREATED = "payment.payment.created";
const TRANSACTION_CREATED = "order.order-transaction.created";
const CREDIT_LINE_CREATED = "order.order-credit-line.created";

const LOCK_TIMEOUT = 30;

/** The order an event is about, when it's about one. */
const orderIdOf = async (
  container: MedusaContainer,
  name: string,
  data: { id?: string; order_id?: string }
): Promise<string | undefined> => {
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  // Its type leaves out `listOrderCreditLines`.
  const orderModule = container.resolve(Modules.ORDER) as any;
  const filters = { id: data.id };
  const config = { select: ["id", "order_id"] };

  switch (name) {
    case TRANSACTION_CREATED:
      return (await orderModule.listOrderTransactions(filters, config))[0]
        ?.order_id;
    case CREDIT_LINE_CREATED:
      return (await orderModule.listOrderCreditLines(filters, config))[0]
        ?.order_id;
    case PAYMENT_CREATED: {
      const { data: payments } = await query.graph({
        entity: "payment",
        fields: ["id", "payment_collection_id"],
        filters,
      });
      const collectionId = payments[0]?.payment_collection_id;
      if (!collectionId) {
        return undefined;
      }
      const { data: links } = await query.graph({
        entity: "order_payment_collection",
        fields: ["order_id"],
        filters: { payment_collection_id: collectionId },
      });
      return links[0]?.order_id;
    }
    default:
      return data.order_id ?? data.id;
  }
};

const readOrder = async (container: MedusaContainer, orderId: string) => {
  const {
    data: [order],
  } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    filters: { id: orderId },
    fields: [
      "id",
      "status",
      "canceled_at",
      "is_draft_order",
      "currency_code",
      "summary",
      // The items have a subtotal only when the order's totals are read.
      "total",
      "subtotal",
      "tax_total",
      "items.*",
      "items.detail.*",
      "items.subtotal",
      "items.product.is_giftcard",
      "payment_collections.payments.id",
      "payment_collections.payments.provider_id",
      "payment_collections.payments.amount",
      "payment_collections.payments.canceled_at",
      "payment_collections.payments.captures.amount",
    ],
  });

  return order;
};

const giftCardItemsOf = (order: any): any[] =>
  (order?.items ?? []).filter((item) => !!item?.product?.is_giftcard);

/** The units of a line the customer keeps: one given back before it was paid issues nothing. */
const unitsToIssue = ({ quantity, detail }: any) =>
  MathBN.sub(
    quantity,
    detail?.return_received_quantity ?? 0,
    detail?.return_dismissed_quantity ?? 0
  ).toNumber();

/**
 * Pagly: an order's gift cards are issued once it is paid in full, however the
 * payment comes, and never for a canceled order. Each event looks at the order
 * as it stands, so an event repeated, late or out of order issues nothing more.
 */
export default async function createGiftCardHandler({
  event: { name, data },
  container,
}: SubscriberArgs<{ id?: string; order_id?: string }>) {
  const orderId = await orderIdOf(container, name, data);

  if (!orderId || !giftCardItemsOf(await readOrder(container, orderId)).length) {
    return;
  }

  // Two of these events often arrive together, and both would issue.
  await container.resolve(Modules.LOCKING).execute(
    `issue-gift-cards:${orderId}`,
    async () => {
      const order = await readOrder(container, orderId);

      if (order && isOrderPaid(order)) {
        await issueGiftCards(container, order);
      }
    },
    { timeout: LOCK_TIMEOUT }
  );
}

const issueGiftCards = async (container: MedusaContainer, order: any) => {
  const giftCardLineItems = giftCardItemsOf(order);

  // Pagly: cards already issued for a line item count toward its quantity.
  const { data: issuedGiftCards } = await container
    .resolve(ContainerRegistrationKeys.QUERY)
    .graph({
      entity: "gift_card",
      filters: {
        line_item_id: giftCardLineItems.map((item) => item.id),
      },
      fields: ["id", "line_item_id"],
    });

  const issuedPerLineItem: Record<string, number> = {};
  for (const issued of issuedGiftCards) {
    issuedPerLineItem[issued.line_item_id] =
      (issuedPerLineItem[issued.line_item_id] ?? 0) + 1;
  }

  for (const giftCardLineItem of giftCardLineItems) {
    // For each gift card line item quantity, create a gift card using for const giftCard of giftCardLineItem.quantity
    for (
      let i = issuedPerLineItem[giftCardLineItem.id] ?? 0;
      i < unitsToIssue(giftCardLineItem);
      i++
    ) {
      const giftCardValue =
        giftCardLineItem.subtotal / giftCardLineItem.quantity;

      await createGiftCardsWorkflow.run({
        input: [
          {
            value: giftCardValue,
            currency_code: order.currency_code,
            line_item_id: giftCardLineItem.id,
            reference: "order",
            reference_id: order.id,
            metadata: {},
          },
        ],
        container,
      });
    }
  }
};

export const config: SubscriberConfig = {
  event: [
    OrderWorkflowEvents.PLACED,
    OrderEditWorkflowEvents.CONFIRMED,
    PAYMENT_CREATED,
    TRANSACTION_CREATED,
    CREDIT_LINE_CREATED,
  ],
};
