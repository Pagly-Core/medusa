import { Redis } from "ioredis"
import { randomUUID } from "node:crypto"
import { setTimeout } from "node:timers/promises"
import { RedisLockingProvider } from "../../src/services/redis-lock"

jest.setTimeout(60000)

/**
 * Pagly: calls that take several keys, against a real Redis. Every caller has
 * its own connection, as every process does.
 */
describe("Redis locking - several keys", () => {
  const url = process.env.REDIS_URL ?? "redis://localhost:6379"
  const clients: Redis[] = []
  let redis: Redis
  let prefix: string

  const connect = () => {
    const client = new Redis(url)
    clients.push(client)
    return client
  }
  const caller = (client = connect()) =>
    new RedisLockingProvider({ redisClient: client as any, prefix }, {} as any)

  /** The keys somebody has now, and who. */
  const held = async () => {
    const names = (await redis.keys(`${prefix}*`)).sort()
    const owners = await Promise.all(names.map((name) => redis.get(name)))
    return Object.fromEntries(
      names.map((name, index) => [name.slice(prefix.length), owners[index]])
    )
  }
  const until = async (is: () => Promise<boolean> | boolean, ms = 3000) => {
    const end = Date.now() + ms
    while (!(await is()) && Date.now() < end) {
      await setTimeout(10)
    }
    expect(await is()).toBe(true)
  }
  const outcome = <T>(running: Promise<T>) =>
    running.then(
      (value) => ({ value }),
      (error) => ({ error: error.message as string })
    )

  beforeAll(() => {
    redis = connect()
  })
  beforeEach(() => {
    prefix = `several:${randomUUID()}:`
  })
  afterEach(async () => {
    const left = await redis.keys(`${prefix}*`)
    left.length && (await redis.del(left))
  })
  afterAll(async () => {
    await Promise.all(clients.map((client) => client.quit()))
  })

  describe("callers that overlap", () => {
    /** Runs every caller over its keys once the holder lets go, and counts who never got in. */
    const race = async (sets: string[][], runs: number) => {
      const callers = sets.map(() => caller())
      const holder = caller()
      let together = 0
      let gaveUp = 0

      await Promise.all(
        Array.from({ length: runs }, async (_, run) => {
          const own = (keys: string[]) => keys.map((key) => `${run}:${key}`)
          const inside = new Map<string, number>()
          const job = (keys: string[]) => async () => {
            for (const key of keys) {
              inside.set(key, (inside.get(key) ?? 0) + 1)
              together += inside.get(key)! > 1 ? 1 : 0
            }
            await setTimeout(20)
            keys.forEach((key) => inside.set(key, inside.get(key)! - 1))
          }

          const holding = holder.execute(own([...new Set(sets.flat())]), () =>
            setTimeout(200 + run * 7)
          )
          await setTimeout(40)
          const all = await Promise.all(
            sets.map((keys, index) =>
              outcome(
                callers[index].execute(own(keys), job(own(keys)), {
                  timeout: 8,
                })
              )
            )
          )
          await holding
          gaveUp += all.filter((one) => "error" in one).length
        })
      )

      expect({ gaveUp, together, left: await held() }).toEqual({
        gaveUp: 0,
        together: 0,
        left: {},
      })
    }

    it("lets two that wait for the same two keys in, one after the other", async () => {
      await race(
        [
          ["reversal", "request"],
          ["reversal", "request"],
        ],
        40
      )
    })

    it("lets two that ask for them in opposite order in", async () => {
      await race(
        [
          ["a", "b"],
          ["b", "a"],
        ],
        40
      )
    })

    it("lets three over overlapping sets in", async () => {
      await race(
        [
          ["a", "b"],
          ["b", "c"],
          ["c", "a"],
        ],
        40
      )
    })
  })

  it("takes the keys by their code units, whatever order they are asked in", async () => {
    const client = connect()
    const provider = caller(client)
    const take = jest.spyOn(client as any, "acquireLock")

    await provider.execute(["b", "é", "a", "B", "é", "10", "9"], async () => {})

    expect(
      take.mock.calls.map(([key]) => String(key).slice(prefix.length))
    ).toEqual(["10", "9", "B", "a", "b", "é"])
  })

  describe("giving up", () => {
    it("counts the timeout for the whole call, and hands back what it took", async () => {
      await redis.set(`${prefix}b`, "other", "PX", 700)
      await redis.set(`${prefix}c`, "other")
      const job = jest.fn(async () => {})

      const startedAt = Date.now()
      expect(
        await outcome(caller().execute(["c", "b", "a"], job, { timeout: 1 }))
      ).toEqual({ error: "Timed-out acquiring lock." })
      const took = Date.now() - startedAt

      expect(took).toBeGreaterThanOrEqual(950)
      expect(took).toBeLessThan(1500)
      // Right away, and not when it would have tried again.
      await setTimeout(100)
      expect(await held()).toEqual({ c: "other" })

      await redis.del(`${prefix}c`)
      await setTimeout(1200)
      expect(job).not.toHaveBeenCalled()
      expect(await held()).toEqual({})
    })

    it("hands back what it took when it doesn't wait", async () => {
      await redis.set(`${prefix}b`, "other")
      const provider = caller()

      expect(
        await outcome(provider.acquire(["a", "b", "c"], { ownerId: "me" }))
      ).toEqual({ error: `Failed to acquire lock for key "b"` })
      expect(await held()).toEqual({ b: "other" })

      // With no owner, one left behind would block its own next try.
      await outcome(provider.acquire(["a", "b"], { expire: 60 }))
      await redis.del(`${prefix}b`)
      expect(
        await outcome(provider.acquire(["a", "b"], { expire: 60 }))
      ).toEqual({ value: undefined })
    })

    it("doesn't hand back what the same owner had from before", async () => {
      const provider = caller()
      await provider.acquire("a", { ownerId: "me" })
      await redis.set(`${prefix}c`, "other")

      await outcome(provider.acquire(["a", "b", "c"], { ownerId: "me" }))

      expect(await held()).toEqual({ a: "me", c: "other" })
    })
  })

  describe("while it waits for the next key", () => {
    it.each([
      [
        "execute",
        async (provider: RedisLockingProvider, seen: () => Promise<void>) =>
          await provider.execute(["a", "b"], seen, { expire: 1, timeout: 10 }),
      ],
      [
        "acquire",
        async (provider: RedisLockingProvider, seen: () => Promise<void>) => {
          await provider.acquire(["a", "b"], {
            ownerId: "me",
            expire: 1,
            awaitQueue: true,
          })
          await seen()
        },
      ],
    ])("%s keeps the ones it has", async (_, run) => {
      await redis.set(`${prefix}b`, "other")
      const other = caller()
      let leases: number[] = []
      const running = run(caller(), async () => {
        leases = await Promise.all(
          ["a", "b"].map((key) => redis.pttl(`${prefix}${key}`))
        )
      })
      await until(async () => "a" in (await held()))

      // Well past the one second its lease was for.
      const refused: string[] = []
      for (let tries = 0; tries < 25; tries++) {
        await setTimeout(100)
        const res = await outcome(other.acquire("a", { ownerId: "other" }))
        "error" in res && refused.push(res.error)
      }
      expect(refused).toHaveLength(25)

      await redis.del(`${prefix}b`)
      await running
      // Both as good as new.
      leases.forEach((lease) => expect(lease).toBeGreaterThan(600))
    })

    it("starts over when it lost one, and never runs beside who has it", async () => {
      await redis.set(`${prefix}b`, "other")
      let otherIsIn = true
      const job = jest.fn(async () => {
        expect(otherIsIn).toBe(false)
        expect(Object.keys(await held())).toEqual(["a", "b"])
        return "done"
      })
      const running = outcome(
        caller().execute(["a", "b"], job, { expire: 1, timeout: 10 })
      )
      await until(async () => "a" in (await held()))

      // Its lease was gone, and somebody else came.
      await redis.set(`${prefix}a`, "somebody")
      await redis.del(`${prefix}b`)
      await setTimeout(1500)
      expect(job).not.toHaveBeenCalled()
      // It lets the second go while it waits for the first again.
      expect(await held()).toEqual({ a: "somebody" })

      otherIsIn = false
      await redis.del(`${prefix}a`)
      expect(await running).toEqual({ value: "done" })
      expect(job).toHaveBeenCalledTimes(1)
      expect(await held()).toEqual({})
    })
  })

  describe("asked with and without waiting", () => {
    it("takes one passed twice once", async () => {
      const provider = caller()
      expect(
        await outcome(
          provider.execute(["a", "a"], async () => held(), { timeout: 1 })
        )
      ).toEqual({ value: { a: expect.stringMatching(/^execute:/) } })

      for (const awaitQueue of [false, true]) {
        // Without an owner too: the second one isn't somebody else's.
        for (const ownerId of ["me", undefined]) {
          const args = { ownerId, awaitQueue, expire: 5 }
          expect(
            await outcome(provider.acquire(["a", "b", "a"], args))
          ).toEqual({
            value: undefined,
          })
          expect(await provider.release(["a", "b", "a"], { ownerId })).toBe(
            true
          )
          expect(await held()).toEqual({})
        }
      }
    })

    it("lets the same owner ask again for more", async () => {
      const provider = caller()
      await provider.acquire(["a", "b"], { ownerId: "me", expire: 5 })
      await provider.acquire(["c", "b", "a"], { ownerId: "me", expire: 60 })

      expect(await held()).toEqual({ a: "me", b: "me", c: "me" })
      for (const key of ["a", "b", "c"]) {
        expect(await redis.pttl(`${prefix}${key}`)).toBeGreaterThan(50_000)
      }
    })

    it("makes the same owner queue for a key it has, until its lease ends", async () => {
      const provider = caller()
      await provider.acquire("b", { ownerId: "me", expire: 1 })

      const startedAt = Date.now()
      await provider.acquire(["b", "a"], {
        ownerId: "me",
        expire: 60,
        awaitQueue: true,
      })

      expect(Date.now() - startedAt).toBeGreaterThan(800)
      expect(await held()).toEqual({ a: "me", b: "me" })
      for (const key of ["a", "b"]) {
        expect(await redis.pttl(`${prefix}${key}`)).toBeGreaterThan(50_000)
      }
    })

    it("keeps locks with no lease without one", async () => {
      await redis.set(`${prefix}b`, "other", "PX", 500)
      await caller().acquire(["a", "b"], { ownerId: "me", awaitQueue: true })

      expect(await held()).toEqual({ a: "me", b: "me" })
      expect(await redis.pttl(`${prefix}a`)).toBe(-1)
      expect(await redis.pttl(`${prefix}b`)).toBe(-1)
    })

    it("releases only what is the owner's", async () => {
      const provider = caller()
      await provider.acquire(["a", "b"], { ownerId: "me" })
      await redis.set(`${prefix}c`, "other")

      expect(await provider.release(["a", "b", "c"], { ownerId: "me" })).toBe(
        false
      )
      expect(await held()).toEqual({ c: "other" })
    })
  })

  it("costs a single key what it did: one call to take it, one to let it go", async () => {
    const client = connect()
    const provider = caller(client)
    const calls = ["acquireLock", "extendLock", "releaseLock"].map((name) =>
      jest.spyOn(client as any, name)
    )

    await provider.execute("a", async () => setTimeout(20))
    expect(calls.map((call) => call.mock.calls.length)).toEqual([1, 0, 1])

    await redis.set(`${prefix}a`, "other", "PX", 300)
    await provider.acquire("a", { ownerId: "me", expire: 1, awaitQueue: true })
    expect(calls[1]).not.toHaveBeenCalled()
  })
})
