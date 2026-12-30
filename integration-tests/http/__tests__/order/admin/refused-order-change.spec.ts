import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"
import { createSentOrder } from "../../fixtures/order"

jest.setTimeout(300000)

/** How long a confirmation may take to answer. It takes well under a second. */
const TIME_LIMIT = 15000

/**
 * Pagly: a change on a placed order that the database refuses. Whoever confirms
 * it gets an answer, nothing of it is kept, its connection goes back to the
 * pool, and the same change can be confirmed once the database takes it.
 */
medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api }) => {
    let order
    let large
    let small

    const post = async (path: string, body = {}) =>
      (await api.post(`/admin/${path}`, body, adminHeaders)).data

    /** The status the confirmation answers with, or that it never did. */
    const confirm = async (path: string) =>
      await api
        .post(`/admin/${path}`, {}, { ...adminHeaders, timeout: TIME_LIMIT })
        .then(({ status }) => status)
        .catch((e) => e.response?.status ?? "no answer")

    const getOrder = async () => {
      const { version, total, items } = (
        await api.get(`/admin/orders/${order.id}`, adminHeaders)
      ).data.order

      return {
        version,
        total,
        units: items.map((i) => `${i.id} ${i.quantity}`).sort(),
      }
    }

    /** The connections of this store left inside a transaction. */
    const OPEN_TRANSACTIONS = `
      from pg_stat_activity
      where datname = current_database()
        and pid <> pg_backend_pid()
        and state like 'idle in transaction%'`
    const getOpenTransactions = async () =>
      (await dbConnection.raw(`select state ${OPEN_TRANSACTIONS}`)).rows

    /** Has the database refuse new rows of a table while it runs. */
    const refusing = async (table: string, run: () => Promise<void>) => {
      await dbConnection.raw(
        `alter table "${table}" add constraint "refused" check (version < 2) not valid`
      )
      try {
        await run()
      } finally {
        // One that hangs holds the table, and would hold what follows too.
        await dbConnection.raw(
          `select pg_terminate_backend(pid) ${OPEN_TRANSACTIONS}`
        )
        await dbConnection.raw(
          `alter table "${table}" drop constraint "refused"`
        )
      }
    }

    beforeEach(async () => {
      const container = getContainer()
      await createAdminUser(dbConnection, adminHeaders, container)
      await post("promotions", {
        code: "SHIP",
        type: "standard",
        status: "active",
        is_automatic: true,
        application_method: {
          type: "fixed",
          target_type: "shipping_methods",
          allocation: "each",
          value: 100,
          max_quantity: 1,
          currency_code: "usd",
        },
      })
      ;({ order, large, small } = await createSentOrder({ api, container }))
    })

    /** Each starts a change, and gives what confirms it. */
    const CHANGES = {
      "an order edit": async () => {
        await post("order-edits", { order_id: order.id })
        await post(`order-edits/${order.id}/items`, {
          items: [{ variant_id: small.variant_id, quantity: 1 }],
        })
        return `order-edits/${order.id}/confirm`
      },
      "a return": async () => {
        const { return: created } = await post("returns", {
          order_id: order.id,
        })
        await post(`returns/${created.id}/request-items`, {
          items: [{ id: large.id, quantity: 1 }],
        })
        return `returns/${created.id}/request`
      },
      "an exchange": async () => {
        const { exchange } = await post("exchanges", { order_id: order.id })
        await post(`exchanges/${exchange.id}/inbound/items`, {
          items: [{ id: large.id, quantity: 1 }],
        })
        await post(`exchanges/${exchange.id}/outbound/items`, {
          items: [{ variant_id: small.variant_id, quantity: 1 }],
        })
        return `exchanges/${exchange.id}/request`
      },
      "a claim": async () => {
        const { claim } = await post("claims", {
          order_id: order.id,
          type: "replace",
        })
        await post(`claims/${claim.id}/claim-items`, {
          items: [{ id: large.id, quantity: 1, reason: "missing_item" }],
        })
        await post(`claims/${claim.id}/outbound/items`, {
          items: [{ variant_id: small.variant_id, quantity: 1 }],
        })
        return `claims/${claim.id}/request`
      },
    }

    /** What the database refuses of the change. */
    const REFUSED = [
      "order_item",
      "order_summary",
      "order_shipping",
      "order_shipping_method_adjustment",
    ]

    describe.each(Object.keys(CHANGES) as (keyof typeof CHANGES)[])(
      "%s",
      (kind) => {
        it.each(REFUSED)("answers when its %s is refused", async (table) => {
          const path = await CHANGES[kind]()
          const before = await getOrder()

          await refusing(table, async () => {
            expect(await confirm(path)).toEqual(500)
            expect(await getOpenTransactions()).toEqual([])
            expect(await getOrder()).toEqual(before)
          })

          expect(await confirm(path)).toEqual(200)
          expect((await getOrder()).version).toEqual(before.version + 1)
        })
      }
    )
  },
})
