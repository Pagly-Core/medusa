import { CreateCartCreditLineDTO } from "@medusajs/framework/types";
import { MathBN, Modules } from "@medusajs/framework/utils";
import {
  createCartCreditLinesWorkflow,
  createLinksWorkflow,
  deleteCartCreditLinesWorkflow,
  dismissLinksWorkflow,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows";
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { PluginModule, TransactionType } from "../../../types";
import { isGiftCardExpired } from "../../../utils/gift-card";
import { giftCardCreditLineMetadata } from "../../../utils/gift-card-credit-line";
import {
  CART_PAYMENT_FIELDS,
  mayBeCharging,
  openSessionIds,
  paymentTaken,
  withoutMovedSessions,
} from "../../../utils/own-charge";
import { retrieveGiftCardsBalanceStep } from "../../gift-cards/steps/retrieve-gift-card-balance";
import { retrieveStoreCreditAccountsStatsStep } from "../../store-credit/steps/retrieve-store-credit-accounts-stats";

/**
 * Pagly: what the cart's own live checkout debits already take from each
 * account (held for a charge with no final answer, or left by an attempt
 * whose undo didn't run), by account ID. Those parts are the cart's: a
 * refresh counts them as available to it, so a held part keeps its line, and
 * the cart's next completion reuses them.
 */
export const retrieveCartOwnDebitsStep = createStep(
  "retrieve-cart-own-debits",
  async function ({ cart_id }: { cart_id: string }, { container }) {
    const storeCredit = container.resolve(PluginModule.STORE_CREDIT) as any;
    const rows: { account_id: string; amount: unknown }[] =
      await storeCredit.listAccountTransactions(
        { reference: "cart", reference_id: cart_id, type: TransactionType.DEBIT },
        { select: ["account_id", "amount"] }
      );

    const byAccount: Record<string, number> = {};
    for (const row of rows) {
      byAccount[row.account_id] = MathBN.add(
        byAccount[row.account_id] ?? 0,
        row.amount as any
      ).toNumber();
    }

    return new StepResponse(byAccount);
  }
);

/**
 * Pagly: which of the accounts and gift cards on a cart are in another
 * currency than its own: they can't pay for it. None while a charge of the
 * cart may have been taken with them.
 */
export const findForeignCreditsStep = createStep(
  "find-foreign-credits",
  async function (
    {
      cart,
      account_ids,
    }: {
      cart: Parameters<typeof openSessionIds>[0] & {
        id: string;
        currency_code: string;
        gift_cards: { id: string; currency_code: string }[];
      };
      account_ids: string[];
    },
    { container }
  ) {
    const storeCredit = container.resolve(PluginModule.STORE_CREDIT) as any;
    const isForeign = ({ currency_code }: { currency_code: string }) =>
      currency_code.toLowerCase() !== cart.currency_code.toLowerCase();
    const accounts: { id: string; currency_code: string }[] =
      account_ids.length
        ? await storeCredit.listStoreCreditAccounts({ id: account_ids })
        : [];
    const foreign = [...accounts, ...cart.gift_cards]
      .filter(isForeign)
      .map(({ id }) => id);

    const staying = withoutMovedSessions(cart);
    if (!foreign.length || paymentTaken(staying)) {
      return new StepResponse([] as string[]);
    }

    const sessionIds = openSessionIds(staying);
    const debits: Parameters<typeof mayBeCharging>[0][] =
      await storeCredit.listAccountTransactions(
        { reference: "cart", reference_id: cart.id, type: TransactionType.DEBIT },
        { select: ["id", "metadata", "created_at"] }
      );

    return new StepResponse(
      debits.some((debit) => mayBeCharging(debit, sessionIds)) ? [] : foreign
    );
  }
);

/**
 * Data to refresh the gift card credit lines on a cart.
 */
export type RefreshCartGiftCardsWorkflowInput = {
  /**
   * The ID of the cart for which to refresh gift card credit lines.
   */
  cart_id: string;
};

/**
 * This workflow refreshes the gift card credit lines on a cart. It removes existing
 * gift card credit lines and recreates them based on current gift card balances,
 * accounting for any changes to the cart total or gift card balances.
 *
 * You can use this workflow within your own customizations or custom workflows,
 * allowing you to wrap custom logic around refreshing cart gift cards.
 *
 * @example
 * const { result } = await refreshCartGiftCardsWorkflow(container)
 *   .run({
 *     input: {
 *       cart_id: "cart_123",
 *     },
 *   })
 *
 * @summary
 *
 * Refresh gift card credit lines on a cart.
 */
export const refreshCartGiftCardsWorkflow = createWorkflow(
  "refresh-cart-gift-card",
  function (input: RefreshCartGiftCardsWorkflowInput) {
    const existingCardQuery = useQueryGraphStep({
      entity: "cart",
      filters: { id: input.cart_id },
      fields: [
        "id",
        "currency_code",
        "total",
        "gift_cards.id",
        "gift_cards.code",
        "gift_cards.currency_code",
        ...CART_PAYMENT_FIELDS,
        "credit_lines.id",
        "credit_lines.amount",
        "credit_lines.reference",
        "credit_lines.reference_id",
        "credit_lines.metadata",
      ],
      options: { throwIfKeyNotFound: true },
    }).config({ name: "get-existing-cart-query" });

    const existingCart = transform(
      { existingCardQuery },
      ({ existingCardQuery }) => {
        return existingCardQuery.data[0];
      }
    );

    const foreignCredits = findForeignCreditsStep({
      cart: existingCart,
      account_ids: transform({ existingCart }, ({ existingCart }) =>
        existingCart.credit_lines
          .filter((line) => line.reference === "store-credit")
          .map((line) => line.reference_id)
      ),
    });

    // Pagly: store credit lines are rebuilt too (capped to the balance left and
    // to what the cart owes), and every card on the cart is unlinked so that
    // only the usable ones are linked again below.
    const toDismiss = transform({ existingCart, foreignCredits }, ({ existingCart, foreignCredits }) => {
      const loyaltyCreditLines = existingCart.credit_lines.filter(
        (creditLine) =>
          creditLine.reference === "gift-card" ||
          creditLine.reference === "store-credit"
      );

      return {
        creditLineIds: loyaltyCreditLines.map((cl) => cl.id),
        giftCardIds: existingCart.gift_cards.map((gc) => gc.id),
        storeCreditLines: loyaltyCreditLines
          .filter(
            (cl) =>
              cl.reference === "store-credit" &&
              !foreignCredits.includes(cl.reference_id)
          )
          .map((cl) => ({
            account_id: cl.reference_id,
            amount: cl.amount,
            metadata: cl.metadata ?? {},
          })),
      };
    });

    deleteCartCreditLinesWorkflow.runAsStep({
      input: {
        id: toDismiss.creditLineIds,
      },
    });

    const linksToDismiss = transform(
      { toDismiss, existingCart },
      ({ toDismiss, existingCart }) => {
        const links = toDismiss.giftCardIds.map((giftCardId) => ({
          [Modules.CART]: { cart_id: existingCart.id },
          [PluginModule.LOYALTY]: { gift_card_id: giftCardId },
        }));

        return links;
      }
    );

    dismissLinksWorkflow.runAsStep({ input: linksToDismiss });

    const giftCardCodes = transform({ existingCart }, ({ existingCart }) => {
      return existingCart.gift_cards.map((gc) => gc.code);
    });

    const giftCardQuery = useQueryGraphStep({
      entity: "gift_card",
      filters: { code: giftCardCodes },
      fields: ["id", "code", "status", "currency_code", "expires_at"],
    }).config({ name: "get-gift-card-query" });

    // expired gift cards are dropped rather than rejected, so that a cart
    // holding a gift card that expired after it was applied can still be
    // refreshed. Their credit lines and links were already removed above.
    // Pagly: so is one in another currency.
    const giftCards = transform(
      { giftCardQuery, foreignCredits },
      ({ giftCardQuery, foreignCredits }) => {
        return giftCardQuery.data.filter(
          (giftCard) =>
            !isGiftCardExpired(giftCard) && !foreignCredits.includes(giftCard.id)
        );
      }
    );

    const giftCardsIds = transform({ giftCards }, ({ giftCards }) => {
      return giftCards.map((gc) => gc.id);
    });

    const giftCardStoreCreditAccountQuery = useQueryGraphStep({
      entity: "gift_card_store_credit_account",
      filters: {
        gift_card_id: giftCardsIds,
      },
      fields: ["id", "store_credit_account_id", "gift_card_id"],
    }).config({ name: "get-gift-card-store-credit-account-query" });

    const { giftCardStoreCreditAccountMap } = transform(
      { giftCardStoreCreditAccountQuery },
      ({ giftCardStoreCreditAccountQuery }) => {
        const giftCardStoreCreditAccountMap: Record<string, string> = {};

        for (const gcsa of giftCardStoreCreditAccountQuery.data) {
          giftCardStoreCreditAccountMap[gcsa.gift_card_id] =
            gcsa.store_credit_account_id;
        }

        return {
          giftCardStoreCreditAccountMap,
        };
      }
    );

    const giftCardsLedgerBalanceMap = retrieveGiftCardsBalanceStep({
      giftCards,
      giftCardStoreCreditAccountMap,
    });

    const cartOwnDebits = retrieveCartOwnDebitsStep({
      cart_id: input.cart_id,
    });

    // Pagly: the cart's own debits are its parts, available to it.
    const giftCardsBalanceMap = transform(
      { giftCards, giftCardsLedgerBalanceMap, giftCardStoreCreditAccountMap, cartOwnDebits },
      ({ giftCards, giftCardsLedgerBalanceMap, giftCardStoreCreditAccountMap, cartOwnDebits }) => {
        const map = { ...giftCardsLedgerBalanceMap };
        for (const giftCard of giftCards) {
          const own =
            cartOwnDebits[giftCardStoreCreditAccountMap[giftCard.id]] ?? 0;
          const stats = map[giftCard.code];
          if (stats && own) {
            map[giftCard.code] = {
              ...stats,
              balance: MathBN.add(stats.balance, own).toNumber(),
            };
          }
        }
        return map;
      }
    );

    // Pagly: a card with nothing left is dropped like an expired one, instead
    // of refusing every later change to the cart.
    const usableGiftCards = transform(
      { giftCards, giftCardsBalanceMap },
      ({ giftCards, giftCardsBalanceMap }) => {
        return giftCards.filter((giftCard) =>
          MathBN.convert(giftCardsBalanceMap[giftCard.code].balance).gt(0)
        );
      }
    );

    const storeCreditAccountIds = transform({ toDismiss }, ({ toDismiss }) => {
      return toDismiss.storeCreditLines.map((line) => line.account_id);
    });

    const storeCreditLedgerBalanceMap = retrieveStoreCreditAccountsStatsStep({
      account_ids: storeCreditAccountIds,
    });

    // Pagly: as for gift cards, the cart's own debits are available to it.
    const storeCreditBalanceMap = transform(
      { storeCreditLedgerBalanceMap, cartOwnDebits },
      ({ storeCreditLedgerBalanceMap, cartOwnDebits }) => {
        const map = { ...storeCreditLedgerBalanceMap };
        for (const [accountId, own] of Object.entries(cartOwnDebits)) {
          const stats = map[accountId];
          if (stats && own) {
            map[accountId] = {
              ...stats,
              balance: MathBN.add(stats.balance, own).toNumber(),
            };
          }
        }
        return map;
      }
    );

    const updatedCardQuery = useQueryGraphStep({
      entity: "cart",
      filters: { id: input.cart_id },
      fields: [
        "id",
        "currency_code",
        "total",
        "gift_cards.code",
        "customer_id",
      ],
      options: { throwIfKeyNotFound: true },
    }).config({ name: "get-cart-query" });

    const cart = transform({ updatedCardQuery }, ({ updatedCardQuery }) => {
      return updatedCardQuery.data[0];
    });

    const creditLinesToCreate = transform(
      {
        giftCardsBalanceMap,
        usableGiftCards,
        cart,
        toDismiss,
        storeCreditBalanceMap,
      },
      ({
        giftCardsBalanceMap,
        usableGiftCards,
        cart,
        toDismiss,
        storeCreditBalanceMap,
      }) => {
        let tempCartTotal = MathBN.convert(cart.total);
        const creditLinesData: CreateCartCreditLineDTO[] = [];

        // Pagly: store credit first, keeping as much of what the shopper chose
        // as the account's balance and the cart still allow.
        for (const line of toDismiss.storeCreditLines) {
          const balance = storeCreditBalanceMap[line.account_id]?.balance ?? 0;
          const amount = MathBN.min(line.amount, balance, tempCartTotal);

          if (amount.gt(0)) {
            creditLinesData.push({
              cart_id: cart.id,
              amount: amount.toNumber(),
              reference: "store-credit",
              reference_id: line.account_id,
              metadata: line.metadata,
            });

            tempCartTotal = tempCartTotal.minus(amount);
          }
        }

        for (const giftCard of usableGiftCards) {
          const stats = giftCardsBalanceMap[giftCard.code];
          const amount = MathBN.min(stats.balance, tempCartTotal);

          if (amount.gt(0)) {
            creditLinesData.push({
              cart_id: cart.id,
              amount: amount.toNumber(),
              reference: "gift-card",
              reference_id: giftCard.id,
              // Pagly: names the card on carts and orders without its code.
              metadata: giftCardCreditLineMetadata(giftCard.code),
            });

            tempCartTotal = tempCartTotal.minus(amount);
          }
        }

        return creditLinesData;
      }
    );

    const creditLines = createCartCreditLinesWorkflow.runAsStep({
      input: creditLinesToCreate,
    });

    const linksToCreate = transform(
      { usableGiftCards, cart },
      ({ usableGiftCards, cart }) => {
        const links = usableGiftCards.map((giftCard) => ({
          [Modules.CART]: { cart_id: cart.id },
          [PluginModule.LOYALTY]: { gift_card_id: giftCard.id },
        }));

        return links;
      }
    );

    createLinksWorkflow.runAsStep({ input: linksToCreate });

    return new WorkflowResponse(creditLines);
  }
);
