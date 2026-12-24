/* eslint-disable @medusajs/use-inject-manager-on-public-methods */
import {
  BigNumberValue,
  Context,
  DAL,
  FindConfig,
  InferEntityType,
  ModulesSdkTypes,
  SoftDeleteReturn,
} from "@medusajs/framework/types";
import {
  InjectManager,
  InjectTransactionManager,
  isDefined,
  MathBN,
  MedusaContext,
  MedusaError,
  MedusaService,
} from "@medusajs/framework/utils";
import { SqlEntityManager } from "@medusajs/framework/mikro-orm/postgresql";
import {
  IStoreCreditModuleService,
  ModuleAccountStats,
  ModuleAccountTransaction,
  ModuleCreditAccount,
  ModuleDebitAccount,
  ModuleRetrieveAccountStats,
  ModuleStoreCreditAccount,
  ModuleStoreCreditAccountFilters,
  ModuleUpdateStoreCreditAccount,
  TransactionType,
  HELD_FOR_KEY,
} from "../../types";
import AccountTransaction from "./models/account-transaction";
import StoreCreditAccount from "./models/store-credit-account";

const heldForSession = (debit: { metadata?: unknown }): string | undefined => {
  const held = (debit.metadata as Record<string, unknown> | null | undefined)?.[
    HELD_FOR_KEY
  ];
  return typeof held === "string" && held ? held : undefined;
};

type InjectedDependencies = {
  baseRepository: DAL.RepositoryService;
  accountTransactionService: ModulesSdkTypes.IMedusaInternalService<any>;
};

class StoreCreditService
  extends MedusaService<{
    StoreCreditAccount: { dto: ModuleStoreCreditAccount };
    AccountTransaction: { dto: ModuleAccountTransaction };
  }>({ StoreCreditAccount, AccountTransaction })
  implements IStoreCreditModuleService
{
  protected baseRepository_: DAL.RepositoryService;
  protected readonly accountTransactionService_: ModulesSdkTypes.IMedusaInternalService<
    InferEntityType<ModuleAccountTransaction>
  >;

  constructor({
    baseRepository,
    accountTransactionService,
  }: InjectedDependencies) {
    super(...arguments);

    this.baseRepository_ = baseRepository;
    this.accountTransactionService_ = accountTransactionService;
  }

  @InjectManager()
  // @ts-expect-error
  async listStoreCreditAccounts(
    filters: ModuleStoreCreditAccountFilters,
    config: FindConfig<ModuleStoreCreditAccount> = {},
    @MedusaContext() sharedContext: Context = {}
  ) {
    const accounts = await super.listStoreCreditAccounts(
      filters,
      config,
      sharedContext
    );

    // Pagly: one grouped ledger read for every listed account, not one per account.
    const statsByAccount = await this.retrieveAccountsStats_(
      accounts.map((account) => account.id),
      sharedContext
    );

    for (const account of accounts) {
      const stats = statsByAccount[account.id];

      account.balance = stats.balance;
      account.credits = stats.credits;
      account.debits = stats.debits;
    }

    return accounts;
  }

  /* Entity: StoreCreditAccount */

  @InjectTransactionManager()
  // @ts-expect-error
  async updateStoreCreditAccounts(
    data: ModuleUpdateStoreCreditAccount | ModuleUpdateStoreCreditAccount[],
    @MedusaContext() sharedContext: Context = {}
  ) {
    /*
      We should only allow updating the whitelisted fields for store credit accounts.
      Changing the customer or currency code will lead to unexpected results where balances are not tracked correctly.
    */
    const whitelistedFields = ["id", "metadata"];
    const normalizedData = Array.isArray(data) ? data : [data];

    normalizedData.forEach((account) => {
      Object.keys(account).forEach((key) => {
        // Pagly: refuse what is outside the whitelist (the check was inverted, so every update failed on `id`).
        if (!whitelistedFields.includes(key)) {
          throw new MedusaError(
            MedusaError.Types.NOT_ALLOWED,
            `Field ${key} is not allowed to be updated`
          );
        }
      });
    });

    return await super.updateStoreCreditAccounts(normalizedData, sharedContext);
  }

  @InjectTransactionManager()
  // @ts-expect-error
  async deleteStoreCreditAccounts(
    ids: string | string[],
    @MedusaContext() sharedContext: Context = {}
  ) {
    /*
      TODO: Before deleting the accounts, we should check if the accounts have any transactions.
      If they do, we should throw an error.

      We should only allow deleting accounts that have no transactions.

      We should not allow deleting accounts that have any transactions.
      We should instead "close" an account only after balance is zero.
    */

    return await super.deleteStoreCreditAccounts(ids, sharedContext);
  }

  @InjectTransactionManager()
  // @ts-expect-error
  async softDeleteStoreCreditAccounts<
    TReturnableLinkableKeys extends string = string
  >(
    ids: string | string[],
    config?: SoftDeleteReturn<TReturnableLinkableKeys>,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<Record<string, string[]> | void> {
    /*
      TODO: Before soft deleting the accounts, we should check if the accounts have any transactions.
      If they do, we should throw an error.

      We should only allow soft deleting accounts that have no transactions.

      We should not allow soft deleting accounts that have any transactions.
      We should instead "close" an account only after balance is zero.
    */

    return await super.softDeleteStoreCreditAccounts(
      ids,
      config,
      sharedContext
    );
  }

  /* Entity: AccountTransaction */

  /**
   * `MedusaService` derives its generated method names from the model name, so
   * the transaction delete method is generated as `deleteAccountTransactions`.
   * `IStoreCreditModuleService` however declares this method as
   * `deleteTransactions`, which meant the declared method did not exist at
   * runtime and every caller threw a `TypeError`.
   *
   * Pagly: the declared name is part of the module's public API, so it is kept,
   * and it soft-deletes: a ledger row is never hard-deleted, so the account's
   * history keeps it (the balance counts live rows only).
   */
  @InjectTransactionManager()
  async deleteTransactions(
    ids: string[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    if (!ids.length) {
      return;
    }

    await this.softDeleteAccountTransactions(ids, {}, sharedContext);
  }

  /**
   * Pagly: gives a cart's checkout debits back by soft-deleting them. Only the
   * cart's own debits (reference `cart`, its id) are touched, whatever `ids`
   * says; with no `ids`, every live debit of the cart is released. A debit
   * held for a charge with no final answer yet (`holdCartDebits`) is released
   * only by `heldFor`, its payment session, which releases only those; without
   * it held debits always stay (`keepHeld` is that default, kept for its
   * callers). Answers the ids released.
   */
  @InjectTransactionManager()
  async releaseCartDebits(
    cartId: string,
    ids?: string[],
    options: { keepHeld?: boolean; heldFor?: string } = {},
    @MedusaContext() sharedContext: Context = {}
  ): Promise<string[]> {
    if (!cartId || (ids && !ids.length)) {
      return [];
    }

    const debits = (
      await this.listCartDebits_(cartId, ids, sharedContext)
    ).filter((debit) => {
      const heldFor = heldForSession(debit);
      if (options.heldFor !== undefined) {
        return heldFor === options.heldFor;
      }
      return !heldFor;
    });
    const released = debits.map((debit) => debit.id as string);

    if (released.length) {
      await this.softDeleteAccountTransactions(released, {}, sharedContext);
    }

    return released;
  }

  /**
   * Pagly: holds a cart's live checkout debits for a charge that has no final
   * answer yet (it timed out, a 3DS is owed): the completion's undo keeps them,
   * so the parts stay taken and can't be spent elsewhere. A late success
   * places the order with them; the provider's final failure releases them
   * (`releaseCartDebits` with `heldFor`). It doesn't check the cart (this
   * module reads no carts): callers use `holdCartDebitsWorkflow`, which holds
   * nothing on a placed cart. Answers the ids held.
   */
  @InjectTransactionManager()
  async holdCartDebits(
    cartId: string,
    paymentSessionId: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<string[]> {
    if (!cartId || !paymentSessionId) {
      return [];
    }

    const debits = await this.listCartDebits_(cartId, undefined, sharedContext);
    if (!debits.length) {
      return [];
    }

    await this.accountTransactionService_.update(
      debits.map((debit) => ({
        id: debit.id,
        metadata: {
          ...((debit.metadata as Record<string, unknown> | null) ?? {}),
          [HELD_FOR_KEY]: paymentSessionId,
        },
      })),
      sharedContext
    );

    return debits.map((debit) => debit.id as string);
  }

  /**
   * Pagly: the cart debits held for a charge with no final answer
   * (`holdCartDebits`), taken before `heldBefore`, oldest first, at most
   * `limit`: what a sweep asks the provider about. Each row names its cart
   * (`reference_id`) and the session it is held for (`metadata`).
   */
  @InjectManager()
  async listHeldCartDebits(
    options: { heldBefore: Date; limit: number },
    @MedusaContext() sharedContext: Context = {}
  ) {
    return await this.accountTransactionService_.list(
      {
        reference: "cart",
        type: TransactionType.DEBIT,
        created_at: { $lt: options.heldBefore },
        metadata: { [HELD_FOR_KEY]: { $ne: null } },
      } as any,
      {
        select: ["id", "reference_id", "metadata", "created_at"],
        order: { created_at: "ASC" },
        take: Math.max(1, Math.floor(options.limit)),
      },
      sharedContext
    );
  }

  /** The cart's live checkout debits (reference `cart`), those of `ids` only when given. */
  protected async listCartDebits_(
    cartId: string,
    ids: string[] | undefined,
    sharedContext: Context
  ) {
    return await this.accountTransactionService_.list(
      {
        reference: "cart",
        reference_id: cartId,
        type: TransactionType.DEBIT,
        ...(ids ? { id: ids } : {}),
      },
      { select: ["id", "metadata"] },
      sharedContext
    );
  }

  @InjectManager()
  async retrieveAccountStats(
    data: ModuleRetrieveAccountStats,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ModuleAccountStats> {
    const { account_id } = data;

    const account = await super.retrieveStoreCreditAccount(
      account_id,
      {},
      sharedContext
    );

    // Pagly: the single read goes through the grouped one.
    const statsByAccount = await this.retrieveAccountsStats_(
      [account.id],
      sharedContext
    );

    return await this.baseRepository_.serialize(statsByAccount[account.id]);
  }

  /**
   * Pagly: balances of many accounts from one grouped ledger query, keyed by
   * account ID. An account with no transactions has a zero balance. Unknown
   * IDs are left out.
   */
  @InjectManager()
  async retrieveAccountsStats(
    accountIds: string[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<Record<string, ModuleAccountStats>> {
    const statsByAccount = await this.retrieveAccountsStats_(
      accountIds,
      sharedContext
    );

    return await this.baseRepository_.serialize(statsByAccount);
  }

  protected async retrieveAccountsStats_(
    accountIds: string[],
    sharedContext: Context = {}
  ): Promise<Record<string, ModuleAccountStats>> {
    const uniqueAccountIds = Array.from(new Set(accountIds));

    if (!uniqueAccountIds.length) {
      return {};
    }

    const manager =
      (sharedContext.transactionManager as SqlEntityManager) ??
      (sharedContext.manager as SqlEntityManager);
    const knex = manager.getTransactionContext() ?? manager.getKnex();

    // TODO: For higher accuracy and precision, we should run the transaction amounts through big number
    // in memory and then use that value for the balance.
    // We need to figure out clever ways to do this without running too many calculations in memory
    const accountBalances: {
      id: string;
      balance: string | null;
      debits: string | null;
      credits: string | null;
    }[] = await knex("store_credit_account as account")
      .select({
        id: "account.id",
        credits: knex.raw(
          `SUM(CASE WHEN at.type = 'credit' THEN at.amount ELSE 0 END)`
        ),
        debits: knex.raw(
          `SUM(CASE WHEN at.type = 'debit' THEN at.amount ELSE 0 END)`
        ),
        balance: knex.raw(
          `SUM(CASE WHEN at.type = 'credit' THEN at.amount::numeric ELSE -at.amount::numeric END)`
        ),
      })
      .leftJoin("store_credit_account_transaction as at", function () {
        this.on("at.account_id", "=", "account.id").andOnNull("at.deleted_at");
      })
      .whereIn("account.id", uniqueAccountIds)
      .groupBy("account.id");

    const statsByAccount: Record<string, ModuleAccountStats> = {};

    for (const accountBalance of accountBalances) {
      statsByAccount[accountBalance.id] = {
        id: accountBalance.id,
        balance: MathBN.convert(accountBalance.balance ?? 0).toNumber(),
        debits: MathBN.convert(accountBalance.debits ?? 0).toNumber(),
        credits: MathBN.convert(accountBalance.credits ?? 0).toNumber(),
      };
    }

    return statsByAccount;
  }

  @InjectTransactionManager()
  async creditAccounts_(
    creditAccountsData: ModuleCreditAccount[],
    @MedusaContext() sharedContext: Context = {}
  ) {
    const transactions: ModuleAccountTransaction[] = [];

    for (const data of creditAccountsData) {
      const { account_id, amount, reference, reference_id, note } = data;

      if (!account_id) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Account ID is required"
        );
      }

      if (!isDefined(amount)) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Amount is required"
        );
      }

      const storeCreditAccount = await super.retrieveStoreCreditAccount(
        account_id,
        {},
        sharedContext
      );

      const createdTransactions = await this.accountTransactionService_.create(
        [
          {
            account_id: storeCreditAccount.id,
            amount,
            type: TransactionType.CREDIT,
            reference,
            reference_id,
            note,
          },
        ],
        sharedContext
      );

      transactions.push(...createdTransactions);
    }

    return transactions;
  }

  @InjectManager()
  async creditAccounts(
    data: ModuleCreditAccount[],
    @MedusaContext() sharedContext: Context = {}
  ) {
    const transactions = await this.creditAccounts_(data, sharedContext);

    return await this.baseRepository_.serialize<ModuleAccountTransaction[]>(
      transactions
    );
  }

  @InjectManager()
  async debitAccounts(
    debitAccountsData: ModuleDebitAccount[],
    @MedusaContext() sharedContext: Context = {}
  ) {
    const transactions = await this.debitAccounts_(
      debitAccountsData,
      sharedContext
    );

    return await this.baseRepository_.serialize<ModuleAccountTransaction[]>(
      transactions
    );
  }

  /**
   * Acquires a row-level lock on the given store credit accounts for the duration
   * of the surrounding transaction.
   *
   * Balances are derived from the transaction ledger rather than stored on the
   * account, so a debit is a check-then-insert: read the balance, verify it covers
   * the amount, then insert the debit. Under Postgres' default READ COMMITTED
   * isolation, concurrent transactions do not observe each other's uncommitted
   * debits, so without a lock two checkouts can both pass the balance check and
   * overspend the same stored value.
   *
   * Locking the account row serializes all debits for that account across
   * processes. Accounts are locked in a deterministic order so that debits
   * spanning multiple accounts cannot deadlock against each other.
   */
  @InjectTransactionManager()
  protected async lockAccountsForUpdate_(
    accountIds: string[],
    @MedusaContext() sharedContext: Context = {}
  ) {
    const uniqueAccountIds = Array.from(new Set(accountIds)).sort();

    if (!uniqueAccountIds.length) {
      return;
    }

    const manager = sharedContext.transactionManager as SqlEntityManager;
    const transactionContext = manager.getTransactionContext();

    if (!transactionContext) {
      /*
        Falling back to a non-transactional connection would release the lock
        immediately and silently reintroduce the double-spend race, so we fail
        loudly instead.
      */
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        "Cannot lock store credit accounts outside of a transaction"
      );
    }

    await transactionContext("store_credit_account")
      .select("id")
      .whereIn("id", uniqueAccountIds)
      .forUpdate();
  }

  @InjectTransactionManager()
  async debitAccounts_(
    debitAccountsData: ModuleDebitAccount[],
    @MedusaContext() sharedContext: Context = {}
  ) {
    const manager = sharedContext.transactionManager as SqlEntityManager;
    const transactions: ModuleAccountTransaction[] = [];

    /*
      Lock every account up front, before any balance is read, so that the
      check-then-insert below is serialized per account.
    */
    await this.lockAccountsForUpdate_(
      debitAccountsData.map((data) => data.account_id).filter(Boolean),
      sharedContext
    );

    for (const data of debitAccountsData) {
      const {
        account_id,
        amount,
        currency_code,
        reference,
        reference_id,
        note,
      } = data;

      const amountBN = MathBN.convert(amount);

      if (!account_id) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Account ID is required"
        );
      }

      if (!isDefined(amount)) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Amount is required"
        );
      }

      if (amountBN.lte(0)) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Amount must be greater than 0"
        );
      }

      // Pagly: the ledger holds numbers alone, so an amount in another
      // currency would be taken as if it were in the account's.
      if (currency_code) {
        const account = await this.retrieveStoreCreditAccount(
          account_id,
          {},
          sharedContext
        );

        if (
          account.currency_code.toLowerCase() !== currency_code.toLowerCase()
        ) {
          throw new MedusaError(
            MedusaError.Types.NOT_ALLOWED,
            `Store credit in ${account.currency_code} can't pay an amount in ${currency_code}`
          );
        }
      }

      const accountStats = await this.retrieveAccountStats(
        { account_id },
        sharedContext
      );

      if (MathBN.convert(accountStats.balance).lt(amountBN)) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Insufficient balance"
        );
      }

      const createdTransaction = await this.accountTransactionService_.create(
        {
          account_id: accountStats.id,
          amount: amountBN,
          type: TransactionType.DEBIT,
          reference,
          reference_id,
          note,
        },
        sharedContext
      );

      transactions.push(createdTransaction);

      await manager.flush();
    }

    return transactions;
  }
}

export default StoreCreditService;
