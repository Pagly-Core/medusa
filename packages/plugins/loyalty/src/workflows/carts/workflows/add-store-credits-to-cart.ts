import { CreateCartCreditLineDTO } from "@medusajs/framework/types";
import { isDefined, MathBN, MedusaError } from "@medusajs/framework/utils";
import {
  acquireLockStep,
  createCartCreditLinesWorkflow,
  deleteCartCreditLinesWorkflow,
  refreshCartItemsWorkflow,
  releaseLockStep,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows";
import {
  createStep,
  createWorkflow,
  parallelize,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { HELD_FOR_KEY, PluginModule, TransactionType } from "../../../types";
import { PluginCartDTO } from "../../../types/cart";
import { ModuleStoreCreditAccount } from "../../../types/store-credit";

/**
 * Pagly: a debit the cart's own checkout already took from an account, and
 * whether a charge with no final answer holds it.
 */
export type CartCheckoutDebit = {
  account_id: string
  amount: number
  is_held: boolean
}

/**
 * Pagly: the debits an earlier attempt to place this cart's order left. They
 * are out of the account's balance, and they are the cart's to use again
 * (`reuseCartDebitsStep`).
 */
export const retrieveCartCheckoutDebitsStep = createStep(
  "retrieve-cart-checkout-debits",
  async function ({ cart_id }: { cart_id: string }, { container }) {
    const storeCredit = container.resolve(PluginModule.STORE_CREDIT) as any;
    const rows: {
      account_id: string
      amount: unknown
      metadata?: Record<string, unknown> | null
    }[] = await storeCredit.listAccountTransactions(
      { reference: "cart", reference_id: cart_id, type: TransactionType.DEBIT },
      { select: ["account_id", "amount", "metadata"] }
    );

    return new StepResponse(
      rows.map(
        (row): CartCheckoutDebit => ({
          account_id: row.account_id,
          amount: MathBN.convert(row.amount as any).toNumber(),
          is_held: !!row.metadata?.[HELD_FOR_KEY],
        })
      )
    );
  }
);

// Pagly: an amount of 0 takes the store credit off the cart.
const takesOff = (input?: { amount?: number }) =>
  isDefined(input?.amount) && MathBN.lte(input!.amount!, 0);

/**
 * Input to validate that a customer's store credit account exists and has a positive balance.
 */
export interface ValidateCustomerStoreCreditAccountStepInput {
  /**
   * The customer's store credit account to validate.
   */
  storeCreditAccount: ModuleStoreCreditAccount
  /**
   * The workflow input. Taking store credit off (an amount of 0) needs neither
   * an account nor a balance.
   */
  input?: { amount?: number }
  /**
   * What the cart's own checkout already took from its accounts.
   */
  cartDebits?: CartCheckoutDebit[]
}

/**
 * This step validates that a customer's store credit account exists and has a positive
 * balance, counting what the cart's own checkout already took from it. It throws an
 * error if the account is not found or has no balance.
 *
 * @example
 * const data = validateCustomerStoreCreditAccountStep({
 *   storeCreditAccount: {
 *     id: "sca_123",
 *     balance: 100,
 *     // other store credit account properties...
 *   },
 * })
 */
export const validateCustomerStoreCreditAccountStep = createStep(
  "validate-customer-store-credit-account",
  async function ({
    storeCreditAccount,
    input,
    cartDebits,
  }: ValidateCustomerStoreCreditAccountStepInput) {
    // Pagly: what is on the cart can always be taken off it. The account may
    // be empty because the cart's own part is held for a charge.
    if (takesOff(input)) {
      return;
    }

    if (!storeCreditAccount) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Store credit account not found for the customer on the cart in that currency.`
      );
    }

    const hasOwnDebit = (cartDebits ?? []).some(
      (debit) => debit.account_id === storeCreditAccount.id
    );

    if (MathBN.lte(storeCreditAccount.balance, 0) && !hasOwnDebit) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Store credit account has no balance`
      );
    }
  }
);

/**
 * Input to validate that a cart is eligible for store credit usage.
 */
export interface ValidateCartStepInput {
  /**
   * The cart to validate.
   */
  cart: PluginCartDTO
  /**
   * The workflow input containing the cart ID used in error messages.
   */
  input: { cart_id: string }
}

/**
 * This step validates that a cart is eligible for store credit usage. It throws an
 * error if the cart is not found, is already completed, does not have a customer,
 * or does not have a currency set.
 *
 * @example
 * const data = validateCartStep({
 *   cart: { ...cart, customer_id: "cust_123", currency_code: "usd" },
 *   input: { cart_id: "cart_123" },
 * })
 */
export const validateCartStep = createStep(
  "validate-cart",
  async function ({
    cart,
    input,
  }: ValidateCartStepInput) {
    if (!cart) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Cart with id ${input.cart_id} not found`
      );
    }

    if (cart.completed_at) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Cart ${cart.id} is already completed.`
      );
    }

    if (!cart.customer_id) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Cart's customer must be set to add store credits`
      );
    }

    if (!cart.currency_code) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Cart's currency must be set to add store credits`
      );
    }
  }
);

/**
 * Input to compute the credit line actions to apply store credits to a cart.
 */
export interface ComputeCreditLineActionsStepInput {
  /**
   * The customer's store credit account. It may be missing only when store credit is taken off.
   */
  storeCreditAccount?: ModuleStoreCreditAccount
  /**
   * The cart to apply store credits to.
   */
  cart: PluginCartDTO
  /**
   * The workflow input containing the amount of store credits to apply.
   */
  input: { amount?: number }
  /**
   * What the cart's own checkout already took from its accounts.
   */
  cartDebits?: CartCheckoutDebit[]
}

/**
 * This step computes the credit lines to create and delete when applying store
 * credits to a cart. It collects the existing store-credit lines to delete and
 * builds a new credit line for the specified amount, or for the full store credit
 * balance if no amount is specified, up to what the cart owes without the lines it
 * deletes. It throws an error if the requested amount is greater than the store
 * credit account balance.
 *
 * @example
 * const data = computeCreditLineActionsStep({
 *   storeCreditAccount: {
 *     id: "sca_123",
 *     balance: 100,
 *     // other store credit account properties...
 *   },
 *   cart: { ...cart, id: "cart_123", total: 50 },
 *   input: { amount: 50 },
 * })
 */
export const computeCreditLineActionsStep = createStep(
  "compute-credit-line-actions",
  async function ({
    storeCreditAccount,
    cart,
    input,
    cartDebits,
  }: ComputeCreditLineActionsStepInput) {
    const creditLinesToCreate: CreateCartCreditLineDTO[] = [];
    const replaced = (cart.credit_lines ?? []).filter(
      (creditLine) => creditLine.reference === "store-credit"
    );
    const creditLinesToDelete = replaced.map((creditLine) => creditLine.id);

    if (storeCreditAccount && !takesOff(input)) {
      // Pagly: the cart's total is what is left to pay with the lines replaced
      // here still on it, so their amount is owed again.
      const owed = replaced.reduce(
        (sum, creditLine) => MathBN.add(sum, creditLine.amount),
        MathBN.convert(cart.total)
      );
      const own = (cartDebits ?? []).filter(
        (debit) => debit.account_id === storeCreditAccount.id
      );
      // Pagly: a debit no charge holds goes back to the account as the order
      // is placed, if no line asks for that very amount.
      const free = own
        .filter((debit) => !debit.is_held)
        .reduce(
          (sum, debit) => MathBN.add(sum, debit.amount),
          MathBN.convert(storeCreditAccount.balance)
        );
      // Pagly: a held one is only used again whole: a line for part of it is a
      // new debit, which the order could not be placed with.
      const held = own
        .filter((debit) => debit.is_held)
        .map((debit) => MathBN.convert(debit.amount));

      const amount = isDefined(input.amount)
        ? MathBN.min(input.amount, owed)
        : MathBN.max(
            MathBN.min(free, owed),
            ...held.filter((part) => part.lte(owed)),
            0
          );
      const isAvailable = isDefined(input.amount)
        ? MathBN.lte(input.amount, free) ||
          held.some((part) => part.eq(input.amount!) && part.eq(amount))
        : amount.gt(0) || owed.lte(0);

      if (!isAvailable) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Amount is greater than the store credit account balance`
        );
      }

      if (amount.gt(0)) {
        creditLinesToCreate.push({
          cart_id: cart.id,
          amount: amount.toNumber(),
          reference: "store-credit",
          reference_id: storeCreditAccount.id,
          metadata: {},
        });
      }
    }

    return new StepResponse({
      creditLinesToCreate,
      creditLinesToDelete,
    });
  }
);

/**
 * Input to apply store credits to a cart.
 */
export interface AddStoreCreditsToCartWorkflowInput {
  /**
   * The ID of the cart to apply store credits to.
   */
  cart_id: string
  /**
   * The amount of store credits to apply. If not provided, the full balance is applied.
   */
  amount?: number
}

/**
 * This workflow applies store credits to a cart. It removes any existing store-credit
 * lines and creates a new credit line for the specified amount, or for the full store
 * credit balance if no amount is specified. The customer must be set on the cart and
 * have a store credit account in the cart's currency.
 *
 * You can use this workflow within your own customizations or custom workflows,
 * allowing you to wrap custom logic around applying store credits to carts.
 *
 * @example
 * const { result } = await addStoreCreditsToCartWorkflow(container)
 *   .run({
 *     input: {
 *       cart_id: "cart_123",
 *       amount: 50,
 *     },
 *   })
 *
 * @summary
 *
 * Apply store credits to a cart.
 */
export const addStoreCreditsToCartWorkflow = createWorkflow(
  "add-store-credits-to-cart",
  function (input: AddStoreCreditsToCartWorkflowInput) {
    acquireLockStep({
      key: input.cart_id,
      timeout: 2,
      ttl: 10,
    });

    const cartQuery = useQueryGraphStep({
      entity: "cart",
      filters: { id: input.cart_id },
      fields: [
        "id",
        "completed_at",
        "currency_code",
        "total",
        "customer_id",
        "credit_lines.*",
      ],
    }).config({ name: "get-cart-query" });

    const cart = transform({ cartQuery }, ({ cartQuery }) => {
      return cartQuery.data[0];
    });

    validateCartStep({ cart, input });

    const storeCreditAccountQuery = useQueryGraphStep({
      entity: "store_credit_account",
      filters: {
        customer_id: cart.customer_id,
        currency_code: cart.currency_code,
      },
      fields: ["id", "balance"],
    }).config({ name: "get-store-credit-account-query" });

    const storeCreditAccount = transform(
      { storeCreditAccountQuery },
      ({ storeCreditAccountQuery }) => {
        return storeCreditAccountQuery.data[0];
      }
    );

    // Pagly: what this cart's own checkout took is not in the balance.
    const cartDebits = retrieveCartCheckoutDebitsStep({
      cart_id: input.cart_id,
    });

    validateCustomerStoreCreditAccountStep({
      storeCreditAccount,
      input,
      cartDebits,
    });

    const creditLineActions = computeCreditLineActionsStep({
      storeCreditAccount,
      cart,
      input,
      cartDebits,
    });

    const [_deletedCreditLines, createdCreditLines] = parallelize(
      deleteCartCreditLinesWorkflow.runAsStep({
        input: {
          id: creditLineActions.creditLinesToDelete,
        },
      }),
      createCartCreditLinesWorkflow.runAsStep({
        input: creditLineActions.creditLinesToCreate,
      })
    );

    refreshCartItemsWorkflow.runAsStep({
      input: { cart_id: input.cart_id },
    });

    releaseLockStep({
      key: input.cart_id,
    });

    return new WorkflowResponse(createdCreditLines);
  }
);
