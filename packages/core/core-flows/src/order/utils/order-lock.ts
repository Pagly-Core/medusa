import { WorkflowData } from "@medusajs/framework/workflows-sdk"
import { useRemoteQueryStep } from "../../common"
import { acquireLockStep, releaseLockStep } from "../../locking"

/**
 * Pagly: what comes back of an order changes one request at a time. The lock is
 * the order's, the one its edits and deliveries take, so the workflow must read
 * the state it checks after this. A second request waits its turn, and finds
 * what the first one left. A workflow run inside another one goes under the
 * outer one's lock.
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

  acquireLockStep({ key: found.order_id, timeout: 10, ttl: 60 })

  return found.order_id
}

/**
 * Pagly: goes last. The lock names no owner, so a step that fails after it
 * would let go of the next request's.
 */
export function releaseOrderLock(orderId: string) {
  releaseLockStep({ key: orderId })
}
