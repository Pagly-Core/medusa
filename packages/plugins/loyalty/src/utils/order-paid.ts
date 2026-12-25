import { BigNumberInput } from "@medusajs/framework/types";
import {
  defaultCurrencies,
  getEpsilonFromDecimalPrecision,
  MathBN,
} from "@medusajs/framework/utils";

/** Authorizes every order with no money moved: a bank transfer or cash. */
export const MANUAL_PAYMENT_PROVIDER_ID = "pp_system_default";

type Amount = { amount?: BigNumberInput | null };

type PaidOrderRefund = Amount & {
  refund_reason?: { label?: string | null; code?: string | null } | null;
};

type PaidOrderPayment = Amount & {
  provider_id?: string | null;
  canceled_at?: string | Date | null;
  captures?: (Amount | null)[] | null;
  refunds?: (PaidOrderRefund | null)[] | null;
};

type PaidOrderCreditLine = Amount & {
  reference?: string | null;
  reference_id?: string | null;
};

export type PaidOrder = {
  status?: string | null;
  canceled_at?: string | Date | null;
  is_draft_order?: boolean | null;
  currency_code?: string | null;
  total?: BigNumberInput | null;
  credit_line_total?: BigNumberInput | null;
  credit_lines?: (PaidOrderCreditLine | null)[] | null;
  items?:
    | ({
        total?: BigNumberInput | null;
        is_giftcard?: boolean | null;
      } | null)[]
    | null;
  payment_collections?:
    | ({ payments?: (PaidOrderPayment | null)[] | null } | null)[]
    | null;
};

/** Credit lines that only put an order's total right after a refund, a return or a cancel: no money. */
const NOT_MONEY = [
  "payment_collection",
  "pagly_return_taken_off",
  "pagly_return_ahead",
  "pagly_return_kept",
  "pagly_order_cancelled",
];

/** What a return leaves the customer not owing: its shipping, or a product the store covers. */
const NOT_OWED = ["pagly_return_shipping", "pagly_return_covered"];

/** Money given back outside the payments: in store credit, or by hand. */
const GIVEN_BACK = ["refund", "pagly_return_by_hand"];

/** Money used before the order was placed. */
const SPENT = ["gift-card", "store-credit"];

/** A line the storefront plugin writes and no list above names yet: it never pays, and can only take off. */
const isUnlisted = (reference: string) =>
  reference.startsWith("pagly_") &&
  ![...NOT_MONEY, ...NOT_OWED, ...GIVEN_BACK].includes(reference);

const sum = (amounts: (BigNumberInput | null | undefined)[]) =>
  amounts.reduce<BigNumberInput>(
    (total, amount) => MathBN.add(total, amount ?? 0),
    0
  );

/** What a payment brought and kept, with what it holds and nobody captured yet. The manual provider holds nothing. */
const stayedOf = (payment: PaidOrderPayment) => {
  const captured = sum((payment.captures ?? []).map((one) => one?.amount));
  const refunded = sum((payment.refunds ?? []).map((one) => one?.amount));
  const holds =
    !payment.canceled_at && payment.provider_id !== MANUAL_PAYMENT_PROVIDER_ID;

  return MathBN.sub(
    holds ? MathBN.max(payment.amount ?? 0, captured) : captured,
    refunded
  );
};

/**
 * Whether core wrote this line for a refund with a reason: it names it by the
 * reason's label and code in place of its own reference. Either can change
 * later, and a label can also name another kind of credit.
 */
const isRefundLine = (
  { amount, reference, reference_id }: PaidOrderCreditLine,
  refunds: (PaidOrderRefund | null)[]
) =>
  MathBN.gt(amount ?? 0, 0) &&
  refunds.some((refund) => {
    const { label, code } = refund?.refund_reason ?? {};
    const isLabel = !!label && label === reference;
    const isCode = !!code && code === reference_id;

    return [...NOT_OWED, ...GIVEN_BACK, ...SPENT].includes(reference ?? "")
      ? isLabel && isCode
      : isLabel || isCode;
  });

/**
 * Checks whether an order is paid in full by money that came in and stayed:
 * its payments less their refunds, what they hold, and the credit on it. An
 * order its gift cards and store credit cover is paid from the start. What
 * core or a return writes on the order for a refund lowers its total, and
 * pays for nothing. A canceled order and a draft never are paid.
 *
 * @param order - The order to check, with its totals, credit lines and payments.
 * @returns Whether the order is paid.
 */
export function isOrderPaid(order: PaidOrder): boolean {
  if (order.canceled_at || order.status === "canceled" || order.is_draft_order) {
    return false;
  }

  const { total, credit_line_total } = order;
  // What nobody could read isn't 0.
  if (total == null || credit_line_total == null) {
    return false;
  }

  const payments = (order.payment_collections ?? [])
    .flatMap((collection) => collection?.payments ?? [])
    .filter((payment): payment is PaidOrderPayment => !!payment);
  const refunds = payments.flatMap((payment) => payment.refunds ?? []);

  const lines = (order.credit_lines ?? []).filter(
    (line): line is PaidOrderCreditLine =>
      !!line &&
      !NOT_MONEY.includes(line.reference ?? "") &&
      !isRefundLine(line, refunds)
  );
  const sumOf = (matches: (reference: string) => boolean) =>
    sum(
      lines
        .filter((line) => matches(line.reference ?? ""))
        .map((line) => line.amount)
    );
  const notOwed = MathBN.max(
    sumOf((reference) => NOT_OWED.includes(reference)),
    0
  );
  // Never above 0, whatever a line that undoes another says.
  const givenBack = MathBN.min(
    sumOf((reference) => GIVEN_BACK.includes(reference)),
    0
  );
  const unlisted = [
    ...new Set(lines.map((line) => line.reference ?? "").filter(isUnlisted)),
  ].map((one) =>
    MathBN.min(
      sumOf((reference) => reference === one),
      0
    )
  );
  const credit = sumOf(
    (reference) =>
      ![...NOT_OWED, ...GIVEN_BACK].includes(reference) &&
      !isUnlisted(reference)
  );

  const stayed = sum([
    ...payments.map(stayedOf),
    credit,
    givenBack,
    ...unlisted,
  ]);

  const giftCards = sum(
    (order.items ?? [])
      .filter((item) => item?.is_giftcard)
      .map((item) => item?.total)
  );
  // The store can let the rest go, never the money on a gift card.
  const owed = MathBN.max(
    MathBN.sub(MathBN.add(total, credit_line_total), notOwed),
    giftCards
  );

  const currency = defaultCurrencies[order.currency_code?.toUpperCase() ?? ""];

  // A total keeps fractions of a cent that no payment can take.
  return MathBN.lt(
    MathBN.sub(owed, stayed),
    getEpsilonFromDecimalPrecision(currency?.decimal_digits)
  );
}
