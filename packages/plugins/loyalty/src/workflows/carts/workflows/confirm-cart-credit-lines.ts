import { BigNumberInput } from "@medusajs/framework/types";
import { MathBN, MedusaError } from "@medusajs/framework/utils";
import { useQueryGraphStep } from "@medusajs/medusa/core-flows";
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { HELD_FOR_KEY, PluginModule, TransactionType } from "../../../types";
import { ModuleGiftCard } from "../../../types/loyalty";
import { ModuleAccountStats } from "../../../types/store-credit";
import { assertAccountCurrency } from "../../../utils/account-currency";
import { isGiftCardExpired } from "../../../utils/gift-card";
import {
  CART_PAYMENT_FIELDS,
  heldForOneOf,
  openSessionIds,
  REUSED_AT_KEY,
} from "../../../utils/own-charge";
import {
  DebitAccountsWorkflowInput,
  debitAccountsWorkflow,
} from "../../store-credit/workflows/debit-accounts";

/**
 * Input to validate that all gift cards on a cart have a positive balance.
 */
export interface ValidateStoreCreditAccountStepInput {
  /**
   * The gift cards to validate.
   */
  giftCards: ModuleGiftCard[]
  /**
   * A map of gift card codes to their current account statistics.
   */
  giftCardsBalanceMap: Record<string, ModuleAccountStats>
}

/**
 * This step validates that all gift cards on the cart have a positive balance.
 * It throws an error for any gift card with zero or negative balance.
 *
 * @example
 * const data = validateStoreCreditAccountStep({
 *   giftCards: [
 *     {
 *       id: "gc_123",
 *       code: "GC-XXXX",
 *       // other gift card properties...
 *     }
 *   ],
 *   giftCardsBalanceMap: {
 *     "GC-XXXX": {
 *       balance: 100,
 *       credit: 150,
 *       debit: 50,
 *     }
 *   },
 * })
 */
export const validateStoreCreditAccountStep = createStep(
  "validate-store-credit-account",
  async function ({
    giftCards,
    giftCardsBalanceMap,
  }: ValidateStoreCreditAccountStepInput) {
    for (const giftCard of giftCards) {
      const stats = giftCardsBalanceMap[giftCard.code];

      if (MathBN.convert(stats.balance).lte(0)) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Gift card (${giftCard.code}) has no balance`
        );
      }
    }
  }
);

/**
 * Input to validate that none of the gift cards applied to a cart have expired.
 */
export interface ValidateGiftCardsNotExpiredStepInput {
  /**
   * The gift cards applied to the cart.
   */
  giftCards: Pick<ModuleGiftCard, "code" | "expires_at">[]
}

/**
 * This step validates that none of the gift cards applied to the cart have
 * expired. It throws an error for any gift card whose expiration date has
 * passed, preventing its remaining balance from being debited at checkout.
 *
 * @example
 * const data = validateGiftCardsNotExpiredStep({
 *   giftCards: [
 *     {
 *       code: "GC-XXXX",
 *       expires_at: null,
 *       // other gift card properties...
 *     }
 *   ],
 * })
 */
export const validateGiftCardsNotExpiredStep = createStep(
  "validate-gift-cards-not-expired",
  async function ({ giftCards }: ValidateGiftCardsNotExpiredStepInput) {
    for (const giftCard of giftCards) {
      if (isGiftCardExpired(giftCard)) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Gift card (${giftCard.code}) has expired`
        );
      }
    }
  }
);

/** A debit the cart's credit lines call for. */
type WantedDebit = {
  account_id: string;
  amount: BigNumberInput;
  /** The cart's: the ledger refuses it on an account in another. Without it, the account's. */
  currency_code?: string;
  reference: string;
  reference_id: string;
  note: string;
};

type CreditedCart = {
  id: string;
  currency_code: string;
  credit_lines?:
    | { reference: string; reference_id: string; amount: BigNumberInput }[]
    | null;
};

/** The debits a cart's credit lines call for, a gift card's on its account. */
export const wantedDebitsOf = (
  cart: CreditedCart,
  accountsByCard: Record<string, string>
): WantedDebit[] =>
  (cart.credit_lines ?? [])
    .filter(
      ({ reference }) =>
        reference === "store-credit" || reference === "gift-card"
    )
    .map((line) => ({
      account_id: accountsByCard[line.reference_id] || line.reference_id,
      amount: line.amount,
      currency_code: cart.currency_code,
      reference: "cart",
      reference_id: cart.id,
      note:
        line.reference === "gift-card" ? "Gift card usage" : "Store credit usage",
    }));

type CartDebitRow = {
  id: string;
  account_id: string;
  amount: BigNumberInput;
  metadata?: Record<string, unknown> | null;
};

/**
 * Pagly: before the cart's credit lines are debited, its live checkout debits
 * from an earlier attempt are used again where they match a line (same
 * account, same amount), so no part is taken twice: one held for a charge with
 * no final answer, which a late success or a retry places the order with, or
 * one an undo couldn't release (it failed, or the process died). A reused
 * debit is no longer held, and says when it was used again. Live cart debits no line calls for are released,
 * except one still held for a charge: only that charge's answer (a success,
 * releaseHeldCartDebitsWorkflow or the sweep) lets it go, so a retry that
 * asks for another amount never frees credit a pending charge still owns.
 * A line in another currency than its account's is refused first: the debit
 * an earlier attempt left may be the same number in the old one. Only one the
 * cart's own payment holds goes on: its shopper paid already.
 * Answers the debits reused and those still to take. The undo puts the
 * released ones and the holds back.
 */
export const reuseCartDebitsStep = createStep(
  "reuse-cart-debits",
  async function (
    {
      cart_id,
      payment_session_ids = [],
      debits,
    }: {
      cart_id: string;
      /** The cart's open payments. */
      payment_session_ids?: string[];
      debits: WantedDebit[];
    },
    { container }
  ) {
    const storeCredit = container.resolve(PluginModule.STORE_CREDIT) as any;
    const accounts: { id: string; currency_code: string }[] = debits.length
      ? await storeCredit.listStoreCreditAccounts({
          id: [...new Set(debits.map((debit) => debit.account_id))],
        })
      : [];
    const live: CartDebitRow[] = await storeCredit.listAccountTransactions(
      { reference: "cart", reference_id: cart_id, type: TransactionType.DEBIT },
      { select: ["id", "account_id", "amount", "metadata"] }
    );

    const heldNow = (row: CartDebitRow) =>
      heldForOneOf(row, payment_session_ids);
    const pool = [
      ...live.filter(heldNow),
      ...live.filter((row) => !heldNow(row)),
    ];
    const reused: CartDebitRow[] = [];
    const toDebit: WantedDebit[] = [];
    for (const wanted of debits) {
      const at = pool.findIndex(
        (row) =>
          row.account_id === wanted.account_id &&
          MathBN.eq(row.amount, wanted.amount)
      );
      const account = accounts.find(({ id }) => id === wanted.account_id);
      if (
        account &&
        wanted.currency_code &&
        !(at !== -1 && heldNow(pool[at]))
      ) {
        assertAccountCurrency(account, wanted.currency_code);
      }
      if (at === -1) {
        toDebit.push(wanted);
      } else {
        reused.push(pool.splice(at, 1)[0]);
      }
    }

    if (reused.length) {
      const reusedAt = new Date().toISOString();
      await storeCredit.updateAccountTransactions(
        // Metadata merges key by key: a key left out stays, and one written
        // as "" is dropped.
        reused.map((row) => ({
          id: row.id,
          metadata: {
            ...(row.metadata ?? {}),
            [HELD_FOR_KEY]: "",
            [REUSED_AT_KEY]: reusedAt,
          },
        }))
      );
    }

    const released = pool
      .filter((row) => !row.metadata?.[HELD_FOR_KEY])
      .map((row) => row.id);
    if (released.length) {
      await storeCredit.softDeleteAccountTransactions(released);
    }

    return new StepResponse(
      { reused, to_debit: toDebit },
      {
        released,
        reused: reused.map((row) => ({
          id: row.id,
          metadata: { [REUSED_AT_KEY]: "", ...(row.metadata ?? {}) },
        })),
      }
    );
  },
  async (undo, { container }) => {
    if (!undo) {
      return;
    }

    const storeCredit = container.resolve(PluginModule.STORE_CREDIT) as any;
    if (undo.released.length) {
      await storeCredit.restoreAccountTransactions(undo.released);
    }
    if (undo.reused.length) {
      await storeCredit.updateAccountTransactions(undo.reused);
    }
  }
);

/**
 * Input to confirm and debit the credit lines on a cart.
 */
export interface ConfirmCartCreditLinesWorkflowInput {
  /**
   * The ID of the cart whose credit lines should be confirmed and debited.
   */
  cart_id: string
}

/**
 * This workflow confirms the credit lines of a cart by debiting the associated
 * store credit and gift card accounts for the credit line amounts. It is typically
 * called before payment authorization to lock in the store credit usage. It returns
 * the debit transactions it created.
 *
 * You can use this workflow within your own customizations or custom workflows,
 * allowing you to wrap custom logic around confirming cart credit lines.
 *
 * @example
 * const { result } = await confirmCartCreditLinesWorkflow(container)
 *   .run({
 *     input: {
 *       cart_id: "cart_123",
 *     },
 *   })
 *
 * @summary
 *
 * Confirm and debit the credit lines on a cart.
 */
export const confirmCartCreditLinesWorkflow = createWorkflow(
  "confirm-cart-credit-lines",
  function (input: ConfirmCartCreditLinesWorkflowInput) {
    const cartQuery = useQueryGraphStep({
      entity: "cart",
      filters: { id: input.cart_id },
      fields: [
        "id",
        "customer_id",
        "currency_code",
        "credit_lines.id",
        "credit_lines.reference",
        "credit_lines.reference_id",
        "credit_lines.amount",
        "gift_cards.id",
        "gift_cards.code",
        "gift_cards.expires_at",
        ...CART_PAYMENT_FIELDS,
      ],
      options: { throwIfKeyNotFound: true },
    }).config({ name: "get-existing-cart-query" });

    const cart = transform({ cartQuery }, ({ cartQuery }) => {
      return cartQuery.data[0];
    });

    const giftCardIds = transform({ cart }, ({ cart }) => {
      return cart.gift_cards.map((gc) => gc.id);
    });

    const storeCreditAccountsQuery = useQueryGraphStep({
      entity: "gift_card_store_credit_account",
      filters: { gift_card_id: giftCardIds },
      fields: ["gift_card_id", "store_credit_account_id"],
    }).config({ name: "get-store-credit-account-query" });

    const storeCreditAccountsMap = transform(
      { storeCreditAccountsQuery },
      ({ storeCreditAccountsQuery }) => {
        return storeCreditAccountsQuery.data.reduce((acc, curr) => {
          acc[curr.gift_card_id] = curr.store_credit_account_id;
          return acc;
        }, {} as Record<string, string>);
      }
    );

    const debitAccountsInput = transform(
      { cart, storeCreditAccountsMap },
      ({ cart, storeCreditAccountsMap }) =>
        wantedDebitsOf(cart as unknown as CreditedCart, storeCreditAccountsMap)
    );

    const settled = reuseCartDebitsStep({
      cart_id: input.cart_id,
      payment_session_ids: transform({ cart }, ({ cart }) =>
        openSessionIds(cart)
      ),
      debits: debitAccountsInput,
    });

    // Pagly: a part reused (held for a late answer) was checked when it was
    // taken: a card that expired meanwhile still pays its part.
    const giftCardsToCheck = transform(
      { cart, settled, storeCreditAccountsMap },
      ({ cart, settled, storeCreditAccountsMap }) => {
        const reusedAccounts = new Set(
          settled.reused.map((row) => row.account_id)
        );
        return cart.gift_cards.filter(
          (giftCard) =>
            !reusedAccounts.has(storeCreditAccountsMap[giftCard.id])
        );
      }
    );

    validateGiftCardsNotExpiredStep({ giftCards: giftCardsToCheck });

    // Pagly: the debits made, so the completion's hook can undo exactly them.
    const debits = debitAccountsWorkflow.runAsStep({
      input: transform(
        { settled },
        ({ settled }) => settled.to_debit as DebitAccountsWorkflowInput
      ),
    });

    const taken = transform({ settled, debits }, ({ settled, debits }) => [
      ...settled.reused,
      ...(debits ?? []),
    ]);

    return new WorkflowResponse(taken);
  }
);
