import { UnitOfWork } from "@medusajs/deps/mikro-orm/core"

/** What `commit` keeps to itself in MikroORM 6.6.14. */
type FlushQueue = {
  working: boolean
  flushQueue: (() => Promise<void>)[]
  doCommit?: () => Promise<void>
}

const PATCHED = Symbol.for("pagly.settle-queued-flushes")

/**
 * Pagly: a flush asked for while the same entity manager runs another waits in
 * a queue, and MikroORM drops that queue when the running one fails: whoever
 * waits never hears back. Services write several things at once in one
 * transaction (`promiseAll`), so a write the database refused left the request
 * without an answer, and its transaction and connection open for good.
 *
 * The ones waiting now fail with the error of the one that failed, whose
 * cleanup already discarded what they were to write. This is MikroORM's own
 * fix (mikro-orm/mikro-orm#9047, in 6.6.22): remove it with that upgrade.
 */
export function settleQueuedFlushes() {
  const prototype = UnitOfWork.prototype as UnitOfWork & { [PATCHED]?: true }
  if (prototype[PATCHED]) {
    return
  }

  const commit = prototype.commit
  prototype.commit = async function (this: UnitOfWork) {
    const unitOfWork = this as unknown as FlushQueue
    // One that waits for its turn, or that a flush asks for itself.
    if (unitOfWork.working) {
      return await commit.call(this)
    }

    try {
      await commit.call(this)
    } catch (error) {
      const waiting = unitOfWork.flushQueue.splice(0)
      // Each only knows how to commit, and ends as that does. It reads it right
      // away, so the class's own is back before anything else runs.
      unitOfWork.doCommit = () => Promise.reject(error)
      waiting.forEach((flush) => void flush())
      delete unitOfWork.doCommit

      throw error
    }
  }
  prototype[PATCHED] = true
}
