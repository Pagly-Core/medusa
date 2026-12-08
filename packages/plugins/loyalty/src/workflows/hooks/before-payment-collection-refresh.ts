import { refreshCartItemsWorkflow } from "@medusajs/medusa/core-flows";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { StepResponse } from "@medusajs/framework/workflows-sdk";
import { refreshCartGiftCardsWorkflow } from "../carts/workflows/refresh-cart-gift-cards";
import { PluginModule } from "../../types";

/** The credit lines the gift card refresh deletes and builds again. */
const LOYALTY_REFERENCES = ["gift-card", "store-credit"];

type CartLoyalty = {
  gift_cards?: ({ id: string } | null)[] | null;
  credit_lines?: ({ id?: string; reference?: string | null } | null)[] | null;
};

/** What the cart held before a rebuild, for its undo. */
type LoyaltySnapshot = {
  cart_id: string;
  credit_line_ids: string[];
  gift_card_ids: string[];
};

const isLoyaltyLine = (line: { reference?: string | null } | null | undefined) =>
  !!line?.reference && LOYALTY_REFERENCES.includes(line.reference);

const loyaltyLineIds = (cart: CartLoyalty | undefined) =>
  (cart?.credit_lines ?? [])
    .filter(isLoyaltyLine)
    .map((line) => line?.id)
    .filter((id): id is string => !!id);

const linkedCardIds = (cart: CartLoyalty | undefined) =>
  (cart?.gift_cards ?? [])
    .map((card) => card?.id)
    .filter((id): id is string => !!id);

const readCartLoyalty = async (container, cartId: string) =>
  (
    await container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "cart",
      fields: ["id", "gift_cards.id", "credit_lines.id", "credit_lines.reference"],
      filters: { id: cartId },
    })
  ).data[0] as CartLoyalty | undefined;

/**
 * Whether the refresh has anything to rebuild: a linked gift card (also a
 * spent or expired one, which the refresh drops) or a gift card or saldo
 * credit line. A cart it cannot read is left to the refresh, whose own
 * read says it was not found.
 */
const holdsLoyalty = (cart: CartLoyalty | undefined) =>
  !cart ||
  !!cart.gift_cards?.some(Boolean) ||
  !!cart.credit_lines?.some(isLoyaltyLine);

/**
 * Before core refreshes a cart's payment collection (every add, update or
 * removal of a line), the cart's gift card and store credit lines are
 * rebuilt against its new total.
 *
 * Pagly: when the refresh fails after the rebuild, the undo puts the cart's
 * loyalty credit lines and gift card links back as they were before it, from a
 * snapshot taken here. It used to cancel the rebuild with the refresh's
 * transaction id, which isn't the rebuild's: the cancel always threw.
 */
export const refreshLoyaltyCreditLines = async (data, stepContext) => {
  const { container, ...sharedContext } = stepContext;

  // Pagly: a cart with neither builds nothing, so the refresh (two cart
  // reads with totals and four nested workflows) is skipped. Its result is
  // not read by core. With no cart id the filter would match every cart, so
  // that refresh is left to fail as it always did.
  const cartId = data.input.cart_id;
  const cart = cartId ? await readCartLoyalty(container, cartId) : undefined;

  if (cartId && !holdsLoyalty(cart)) {
    // null, not undefined: StepResponse would hand the output to compensate.
    return new StepResponse([], null);
  }

  const { result } = await refreshCartGiftCardsWorkflow.run({
    input: { cart_id: data.input.cart_id },
    container,
    context: { ...sharedContext },
  });

  const snapshot: LoyaltySnapshot | null = cartId
    ? {
        cart_id: cartId,
        credit_line_ids: loyaltyLineIds(cart),
        gift_card_ids: linkedCardIds(cart),
      }
    : null;

  return new StepResponse(result, snapshot);
};

export const cancelLoyaltyCreditLines = async (
  snapshot: LoyaltySnapshot | null | undefined,
  stepContext
) => {
  if (!snapshot?.cart_id) {
    return;
  }

  const { container } = stepContext;
  const now = await readCartLoyalty(container, snapshot.cart_id);
  const cartModule = container.resolve(Modules.CART);
  const link = container.resolve(ContainerRegistrationKeys.LINK);

  // The rebuild's loyalty lines go; the lines it removed (soft-deleted) come back.
  const rebuilt = loyaltyLineIds(now).filter(
    (id) => !snapshot.credit_line_ids.includes(id)
  );
  if (rebuilt.length) {
    await cartModule.deleteCreditLines(rebuilt);
  }
  if (snapshot.credit_line_ids.length) {
    await cartModule.restoreCreditLines(snapshot.credit_line_ids);
  }

  // The cards it unlinked are linked again; any it linked anew is unlinked.
  const linked = linkedCardIds(now);
  const cardLink = (giftCardId: string) => ({
    [Modules.CART]: { cart_id: snapshot.cart_id },
    [PluginModule.LOYALTY]: { gift_card_id: giftCardId },
  });
  const relink = snapshot.gift_card_ids.filter((id) => !linked.includes(id));
  const unlink = linked.filter((id) => !snapshot.gift_card_ids.includes(id));
  if (relink.length) {
    await link.create(relink.map(cardLink));
  }
  if (unlink.length) {
    await link.dismiss(unlink.map(cardLink));
  }
};

(refreshCartItemsWorkflow.hooks as any).beforeRefreshingPaymentCollection(
  refreshLoyaltyCreditLines,
  cancelLoyaltyCreditLines
);
