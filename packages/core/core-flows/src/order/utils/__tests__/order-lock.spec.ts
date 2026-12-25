import { MedusaContainer } from "@medusajs/framework"
import { asValue, createContainer } from "@medusajs/framework/awilix"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { acquireOrderLockOf, releaseOrderLock } from "../order-lock"

/**
 * Pagly: an order's lock runs out after a minute, so that a process that dies
 * doesn't keep it. A run that is still going keeps it as long as it needs.
 */

const MINUTE = 60 * 1000

/** Locks that run out, and tell their owners apart, as Redis' do. */
const fakeLocking = () => {
  const locks = new Map<string, { ownerId: string; until: number }>()

  return {
    acquire: jest.fn(
      async (key: string, { ownerId = "*", expire = 0 } = {} as any) => {
        const lock = locks.get(key)
        const isTaken =
          !!lock &&
          lock.until > Date.now() &&
          (ownerId === "*" || lock.ownerId !== ownerId)
        if (isTaken) {
          throw new MedusaError(MedusaError.Types.CONFLICT, "busy")
        }
        locks.set(key, { ownerId, until: Date.now() + expire * 1000 })
      }
    ),
    release: jest.fn(async (keys: string | string[], { ownerId = "*" } = {}) =>
      [keys]
        .flat()
        .every(
          (key) => locks.get(key)?.ownerId === ownerId && locks.delete(key)
        )
    ),
  }
}

let work: () => Promise<void>
const workStep = createStep("order-lock-spec-work", async () => await work())
const lockedWorkflow = createWorkflow("order-lock-spec", function () {
  const lock = acquireOrderLockOf("return", "ret_1")
  workStep()
  releaseOrderLock(lock)
  return new WorkflowResponse(void 0)
})

const setUp = () => {
  const locking = fakeLocking()
  const container = createContainer() as unknown as MedusaContainer
  container.register({
    [Modules.LOCKING]: asValue(locking),
    [ContainerRegistrationKeys.LOGGER]: asValue({ warn: jest.fn() }),
    [ContainerRegistrationKeys.REMOTE_QUERY]: asValue(async () => [
      { id: "ret_1", order_id: "order_1" },
    ]),
  })
  const isFree = async () =>
    await locking.acquire("order_1", { ownerId: "other", expire: 1 }).then(
      async () => await locking.release("order_1", { ownerId: "other" }),
      () => false
    )

  /** Starts it, and stops where the work is. */
  const start = async () => {
    let end: (error?: Error) => void = () => {}
    const started = new Promise<void>((begun) => {
      work = () =>
        new Promise((resolve, reject) => {
          end = (error) => (error ? reject(error) : resolve())
          begun()
        })
    })
    const run = lockedWorkflow(container).run({ throwOnError: false })
    await started

    return {
      end: async (error?: Error) => {
        end(error)
        return await run
      },
    }
  }

  return { locking, isFree, start }
}

describe("the order's lock", () => {
  beforeEach(() => {
    jest.useFakeTimers({
      doNotFake: ["nextTick", "setImmediate", "queueMicrotask"],
    })
  })
  afterEach(() => {
    jest.useRealTimers()
  })

  it("stays with a run that takes longer than its term, and is let go at the end", async () => {
    const { isFree, start } = setUp()
    const { end } = await start()

    for (let minute = 0; minute < 5; minute++) {
      await jest.advanceTimersByTimeAsync(MINUTE)
      expect(await isFree()).toBe(false)
    }

    const { errors } = await end()
    expect(errors).toEqual([])
    expect(await isFree()).toBe(true)
    await jest.advanceTimersByTimeAsync(MINUTE)
    expect(await isFree()).toBe(true)
  })

  it("is let go once a run that took longer fails", async () => {
    const { isFree, start } = setUp()
    const { end } = await start()
    await jest.advanceTimersByTimeAsync(2 * MINUTE)

    const { errors } = await end(new Error("no database"))

    expect(errors).toHaveLength(1)
    await jest.advanceTimersByTimeAsync(MINUTE)
    expect(await isFree()).toBe(true)
  })

  it("doesn't fail a run that ended when it can't be let go, and runs out", async () => {
    const { locking, isFree, start } = setUp()
    const { end } = await start()
    locking.release.mockRejectedValueOnce(new Error("no connection"))

    const { errors } = await end()

    expect(errors).toEqual([])
    expect(await isFree()).toBe(false)
    await jest.advanceTimersByTimeAsync(MINUTE)
    expect(await isFree()).toBe(true)
  })

  it("isn't taken from whoever has it when the run ends after losing it", async () => {
    const { locking, isFree, start } = setUp()
    const { end } = await start()
    // The provider lost it, and another request took it.
    locking.release.mockClear()
    await locking.release("order_1", {
      ownerId: locking.acquire.mock.calls[0][1].ownerId,
    })
    await locking.acquire("order_1", { ownerId: "next", expire: 600 })

    await end()

    expect(await isFree()).toBe(false)
  })

  it("isn't taken back once it ran out and another request finished with it", async () => {
    const { locking, isFree, start } = setUp()
    await start()
    const real = locking.acquire.getMockImplementation()!
    locking.acquire.mockImplementation(async () => {
      throw new Error("the provider can't be reached")
    })
    await jest.advanceTimersByTimeAsync(MINUTE + 1000)
    locking.acquire.mockImplementation(real)
    // Taken and let go.
    expect(await isFree()).toBe(true)

    await jest.advanceTimersByTimeAsync(MINUTE)

    expect(await isFree()).toBe(true)
  })

  it("isn't taken back once another request was seen with it", async () => {
    const { locking, isFree, start } = setUp()
    await start()
    await locking.release("order_1", {
      ownerId: locking.acquire.mock.calls[0][1].ownerId,
    })
    await locking.acquire("order_1", { ownerId: "next", expire: 600 })
    await jest.advanceTimersByTimeAsync(MINUTE / 2)
    await locking.release("order_1", { ownerId: "next" })

    await jest.advanceTimersByTimeAsync(MINUTE / 2)

    expect(await isFree()).toBe(true)
  })

  it("isn't taken back by a renewal that was still on its way at the end", async () => {
    const { locking, isFree, start } = setUp()
    const { end } = await start()
    const real = locking.acquire.getMockImplementation()!
    let arrive: () => void = () => {}
    const arrived = new Promise<void>((resolve) => (arrive = resolve))
    locking.acquire.mockImplementation(async (...args) => {
      await arrived
      await real(...args)
    })
    await jest.advanceTimersByTimeAsync(2 * MINUTE)
    locking.acquire.mockImplementation(real)

    const ended = end()
    await jest.advanceTimersByTimeAsync(1000)
    arrive()
    await ended

    expect(await isFree()).toBe(true)
  })

  it("is kept through a renewal that fails", async () => {
    const { locking, isFree, start } = setUp()
    await start()
    locking.acquire.mockRejectedValueOnce(new Error("the connection was reset"))

    await jest.advanceTimersByTimeAsync(2 * MINUTE)

    expect(await isFree()).toBe(false)
  })

  it("isn't kept for good by a run that never ends", async () => {
    const { isFree, start } = setUp()
    await start()

    await jest.advanceTimersByTimeAsync(15 * MINUTE)

    expect(await isFree()).toBe(true)
  })
})
