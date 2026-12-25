import { BigNumberInput } from "@medusajs/framework/types";
import {
  defaultCurrencies,
  getEpsilonFromDecimalPrecision,
  MathBN,
} from "@medusajs/framework/utils";

/** Authorizes every order with no money moved: a bank transfer or cash. */
export const MANUAL_PAYMENT_PROVIDER_ID = "pp_system_default";

type PaidOrderPayment = {
  provider_id?: string | null;
  amount?: BigNumberInput | null;
  canceled_at?: string | Date | null;
  captures?: ({ amount?: BigNumberInput | null } | null)[] | null;
};

export type PaidOrder = {
  status?: string | null;
  canceled_at?: string | Date | null;
  is_draft_order?: boolean | null;
  currency_code?: string | null;
  summary?: { pending_difference?: BigNumberInput | null } | null;
  payment_collections?:
    | ({ payments?: (PaidOrderPayment | null)[] | null } | null)[]
    | null;
};

/** What a payment holds and nobody captured yet. The manual provider holds nothing. */
const heldBy = (payment: PaidOrderPayment | null) => {
  if (
    !payment ||
    payment.canceled_at ||
    payment.provider_id === MANUAL_PAYMENT_PROVIDER_ID
  ) {
    return MathBN.convert(0);
  }

  const captured = (payment.captures ?? []).reduce(
    (total, capture) => MathBN.add(total, capture?.amount ?? 0),
    MathBN.convert(0)
  );

  return MathBN.max(MathBN.sub(payment.amount ?? 0, captured), 0);
};

/**
 * Checks whether an order is paid in full: nothing is left to pay once what
 * its payments hold is counted. An order its gift cards and store credit
 * cover is paid from the start. A canceled order and a draft never are.
 *
 * @param order - The order to check, with its summary and payments.
 * @returns Whether the order is paid.
 */
export function isOrderPaid(order: PaidOrder): boolean {
  if (order.canceled_at || order.status === "canceled" || order.is_draft_order) {
    return false;
  }

  const pending = order.summary?.pending_difference;
  // What nobody could read isn't 0.
  if (pending === undefined || pending === null) {
    return false;
  }

  const held = (order.payment_collections ?? [])
    .flatMap((collection) => collection?.payments ?? [])
    .reduce(
      (total, payment) => MathBN.add(total, heldBy(payment)),
      MathBN.convert(0)
    );

  const currency = defaultCurrencies[order.currency_code?.toUpperCase() ?? ""];

  // A total keeps fractions of a cent that no payment can take.
  return MathBN.lt(
    MathBN.sub(pending, held),
    getEpsilonFromDecimalPrecision(currency?.decimal_digits)
  );
}
