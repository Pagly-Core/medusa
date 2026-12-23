import { ILockingModule } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import {
  createStep,
  StepResponse,
  WorkflowData,
} from "@medusajs/framework/workflows-sdk"
import { randomUUID } from "node:crypto"
import { setTimeout as wait } from "node:timers/promises"
import { useRemoteQueryStep } from "../../common"

/** Seconds. A process that dies keeps the order for this long at most. */
const TERM = 60
/** How long a run that is still going keeps it. */
const LONGEST_RUN = 10 * TERM
/** How long another request waits for it, and between tries. */
const WAIT = 10
const RETRY = 0.3

type OrderLock = { key: string; ownerId: string }

/** The locks this process holds, by owner: each stops renewing its own. */
const renewals = new Map<string, () => Promise<unknown>>()

const keepRenewed = (locking: ILockingModule, { key, ownerId }: OrderLock) => {
  const until = Date.now() + LONGEST_RUN * 1000
  let renewing: Promise<unknown> = Promise.resolve()

  const timer = setInterval(() => {
    if (Date.now() >= until) {
      clearInterval(timer)
      renewals.delete(ownerId)
      return
    }
    // One that fails leaves two more before the term is over.
    renewing = locking.acquire(key, { ownerId, expire: TERM }).catch(() => {})
  }, (TERM * 1000) / 3)
  timer.unref()

  renewals.set(ownerId, async () => {
    clearInterval(timer)
    renewals.delete(ownerId)
    // One still on its way would take the lock back after it is let go.
    await renewing
  })
}

const letGo = async (locking: ILockingModule, { key, ownerId }: OrderLock) => {
  await renewals.get(ownerId)?.()
  await locking.release(key, { ownerId })
}

const acquireOrderLockStep = createStep(
  "acquire-order-lock",
  async (key: string, { container, parentStepIdempotencyKey }) => {
    // Under the outer workflow's lock.
    if (parentStepIdempotencyKey) {
      return StepResponse.skip() as unknown as StepResponse<OrderLock>
    }

    const locking = container.resolve(Modules.LOCKING)
    const lock: OrderLock = { key, ownerId: `order-lock:${randomUUID()}` }
    const tryUntil = Date.now() + WAIT * 1000

    while (true) {
      try {
        await locking.acquire(key, { ownerId: lock.ownerId, expire: TERM })
        break
      } catch (e) {
        if (Date.now() >= tryUntil) {
          throw e
        }
      }
      await wait(RETRY * 1000)
    }
    keepRenewed(locking, lock)

    return new StepResponse(lock, lock)
  },
  async (lock, { container }) => {
    if (lock) {
      await letGo(container.resolve(Modules.LOCKING), lock)
    }
  }
)

const releaseOrderLockStep = createStep(
  "release-order-lock",
  async (lock: OrderLock, { container, parentStepIdempotencyKey }) => {
    if (parentStepIdempotencyKey) {
      return StepResponse.skip() as unknown as StepResponse<undefined>
    }

    await letGo(container.resolve(Modules.LOCKING), lock)

    return new StepResponse(undefined)
  }
)

/**
 * Pagly: what comes back of an order changes one request at a time. The lock is
 * the order's, the one its edits and deliveries take, so the workflow must read
 * the state it checks after this. A second request waits its turn, and finds
 * what the first one left. A workflow run inside another one goes under the
 * outer one's lock.
 *
 * It is this run's own, and renewed while the run goes on, so a slow provider
 * doesn't let another request in half way.
 */
export function acquireOrderLockOf(
  entryPoint: "return" | "order_exchange" | "order_claim",
  id: WorkflowData<string> | string
) {
  const found: { order_id: string } = useRemoteQueryStep({
    entry_point: entryPoint,
    fields: ["id", "order_id"],
    variables: { id },
    list: false,
    throw_if_key_not_found: true,
  }).config({ name: "order-to-lock-query" })

  return acquireOrderLockStep(found.order_id)
}

/** Pagly: goes last: what fails after it is undone without the lock. */
export function releaseOrderLock(lock: WorkflowData<OrderLock>) {
  releaseOrderLockStep(lock)
}
