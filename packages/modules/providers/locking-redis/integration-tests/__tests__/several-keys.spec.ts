import { Redis } from "ioredis"
import { randomUUID } from "node:crypto"
import { AddressInfo, connect as dial, createServer, Socket } from "node:net"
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
      names.map((name, index) => [
        name.slice(prefix.length),
        // Without what says which call of the owner took it.
        owners[index]?.replace(/\|call:[\da-f-]{36}$/, ""),
      ])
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
      // It asks again at set times: "b" at 630 ms, and "c" at 940 and 1260.
      const random = jest.spyOn(Math, "random").mockReturnValue(0)
      await redis.set(`${prefix}b`, "other", "PX", 600)
      await redis.set(`${prefix}c`, "other")
      const job = jest.fn(async () => {})

      const startedAt = Date.now()
      expect(
        await outcome(caller().execute(["c", "b", "a"], job, { timeout: 1 }))
      ).toEqual({ error: "Timed-out acquiring lock." })
      const took = Date.now() - startedAt
      random.mockRestore()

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

  describe("two calls of the same owner at once", () => {
    const me = { ownerId: "me", expire: 60 }

    it("a refused one leaves what the other was given", async () => {
      await redis.set(`${prefix}z`, "other")
      const [first, second] = [caller(), caller()]
      const shared = ["a", "b", "c", "d"]

      for (let round = 0; round < 60; round++) {
        const refused = outcome(first.acquire([...shared, "z"], me))
        // Now and then in between two of the other's keys.
        await setTimeout(round % 3)
        await second.acquire(shared, me)

        expect(await refused).toEqual({
          error: `Failed to acquire lock for key "z"`,
        })
        expect(Object.keys(await held())).toEqual([...shared, "z"])
        await second.release(shared, me)
      }
    })

    it("leaves nothing when both are refused", async () => {
      await redis.set(`${prefix}z`, "other")
      const callers = [caller(), caller()]

      for (let round = 0; round < 60; round++) {
        await Promise.all(
          callers.map((one) => outcome(one.acquire(["a", "b", "z"], me)))
        )
        expect(await held()).toEqual({ z: "other" })
      }
    })

    it("one that fails while it waits leaves what the other was given", async () => {
      await redis.set(`${prefix}b`, "other")
      const client = connect()
      const waiting = outcome(
        caller(client).acquire(["a", "b"], { ...me, awaitQueue: true })
      )
      await until(async () => "a" in (await held()))
      await caller().acquire("a", me)

      jest
        .spyOn(client as any, "acquireLock")
        .mockRejectedValueOnce(new Error("Connection is closed."))
      expect(await waiting).toEqual({ error: "Connection is closed." })
      await setTimeout(100)
      expect(await held()).toEqual({ a: "me", b: "other" })
    })
  })

  it("keeps a key its owner asks for again while it waits", async () => {
    await redis.set(`${prefix}b`, "other")
    const client = connect() as any
    const provider = caller(client)
    const take = jest.spyOn(client, "acquireLock")
    const args = { ownerId: "me", expire: 1 }
    const waiting = provider.acquire(["a", "b"], {
      ...args,
      awaitQueue: true,
    })
    await until(async () => "a" in (await held()))
    await caller().acquire("a", args)
    await setTimeout(1500)
    await redis.del(`${prefix}b`)
    await waiting

    expect(await held()).toEqual({ a: "me", b: "me" })
    // It never started over.
    expect(
      take.mock.calls.filter(([key]) => key === `${prefix}a`)
    ).toHaveLength(1)
  })

  describe("when redis takes a key and the answer is lost", () => {
    /** Runs the first command that takes keys as `cut` says. */
    const cutting = (cut: (take: () => Promise<number>) => Promise<number>) => {
      const client = connect() as any
      const provider = caller(client)
      let isFirst = true
      for (const name of ["acquireLock", "acquireLocks"]) {
        const command = client[name]?.bind(client)
        client[name] = (...args: unknown[]) => {
          const take = () => command(...args)
          const first = isFirst
          isFirst = false
          return first ? cut(take) : take()
        }
      }
      return provider
    }
    const lost = async (take: () => Promise<number>) => {
      await take()
      throw new Error("Connection is closed.")
    }

    it.each([
      [false, undefined],
      [true, undefined],
      [false, "me"],
      [true, "me"],
    ])(
      "lets it go (awaitQueue: %s, owner: %s)",
      async (awaitQueue, ownerId) => {
        expect(
          await outcome(
            cutting(lost).acquire(["a", "b"], { ownerId, awaitQueue })
          )
        ).toEqual({ error: "Connection is closed." })
        // It doesn't wait for that before it says so.
        await until(async () => !Object.keys(await held()).length)
      }
    )

    it("leaves the ones the owner had from before", async () => {
      await caller().acquire("a", { ownerId: "me" })

      await outcome(cutting(lost).acquire(["a", "b"], { ownerId: "me" }))
      await setTimeout(100)
      expect(await held()).toEqual({ a: "me" })
    })

    // What the client does by itself when the connection comes back.
    it.each([false, true])(
      "knows its own when it is sent again (awaitQueue: %s)",
      async (awaitQueue) => {
        const provider = cutting(async (take) => {
          await take()
          return await take()
        })

        const startedAt = Date.now()
        expect(
          await outcome(provider.acquire(["a", "b"], { awaitQueue, expire: 5 }))
        ).toEqual({ value: undefined })
        // It didn't wait for its own lease to end.
        expect(Date.now() - startedAt).toBeLessThan(1000)
        expect(await held()).toEqual({ a: "*", b: "*" })
        expect(await caller().release(["a", "b"])).toBe(true)
      }
    )
  })

  describe("with redis out of reach", () => {
    /** A way to redis that can be cut, and a client that gives a command up after some 600 ms. */
    const cuttable = async () => {
      const { hostname, port } = new URL(url)
      const sockets = new Set<Socket>()
      let answers = true
      const server = createServer((near) => {
        const far = dial(Number(port || 6379), hostname)
        for (const [from, to] of [
          [near, far],
          [far, near],
        ]) {
          sockets.add(from)
          from.on(
            "data",
            (data) => (from === near || answers) && to.write(data)
          )
          from.on("close", () => to.destroy())
          from.on("error", () => {})
        }
      })
      const open = (port = 0) =>
        new Promise<void>((resolve) =>
          server.listen(port, "127.0.0.1", resolve)
        )
      await open()
      const at = (server.address() as AddressInfo).port
      const client = new Redis(at, "127.0.0.1", {
        retryStrategy: () => 100,
        maxRetriesPerRequest: 5,
      })
      client.on("error", () => {})
      await client.ping()

      return {
        client,
        cut: () => {
          server.close()
          sockets.forEach((socket) => socket.destroy())
          sockets.clear()
        },
        restore: () => {
          answers = true
          return open(at)
        },
        /** Redis still hears it, and it doesn't hear redis. */
        silence: () => (answers = false),
        end: async () => {
          client.disconnect()
          sockets.forEach((socket) => socket.destroy())
          server.close()
        },
      }
    }
    const unhandled = jest.fn()
    beforeEach(() => {
      unhandled.mockClear()
      process.on("unhandledRejection", unhandled)
    })
    afterEach(() => {
      process.off("unhandledRejection", unhandled)
    })

    it.each([false, true])(
      "fails as soon as one command does (awaitQueue: %s)",
      async (awaitQueue) => {
        const way = await cuttable()
        const provider = caller(way.client)
        way.cut()

        const startedAt = Date.now()
        const took = async (running: Promise<unknown>) => {
          expect(await outcome(running)).toHaveProperty("error")
          return Date.now() - startedAt
        }
        const [one, whole] = await Promise.all([
          took(way.client.ping()),
          took(provider.acquire(["a", "b"], { awaitQueue })),
        ])
        expect(whole).toBeLessThan(one + 200)

        // What it couldn't hand back is nobody's unhandled error.
        await setTimeout(1500)
        expect(unhandled).not.toHaveBeenCalled()
        await way.end()
      }
    )

    it.each([
      [false, undefined],
      [true, undefined],
      [false, "me"],
      [true, "me"],
    ])(
      "leaves nothing behind when it comes back (awaitQueue: %s, owner: %s)",
      async (awaitQueue, ownerId) => {
        const way = await cuttable()
        const provider = caller(way.client)
        way.silence()
        const running = outcome(
          provider.acquire(["a", "b"], { ownerId, awaitQueue })
        )
        // With no lease: nothing else would let it go.
        await until(async () => "a" in (await held()))
        way.cut()
        expect(await running).toHaveProperty("error")
        expect(await held()).toHaveProperty("a")

        await way.restore()
        await until(async () => !Object.keys(await held()).length)
        // And the next try gets in.
        expect(
          await outcome(provider.acquire(["a", "b"], { ownerId, awaitQueue }))
        ).toEqual({ value: undefined })
        await way.end()
      }
    )
  })

  it("takes an owner for what it is, whatever its name has in it", async () => {
    const provider = caller()
    const ownerId = "me|call:x"
    for (let ask = 0; ask < 4; ask++) {
      expect(
        await outcome(provider.acquire(["a", "b"], { ownerId, expire: 60 }))
      ).toEqual({ value: undefined })
    }
    expect(await outcome(provider.acquire("a", { ownerId: "me" }))).toEqual({
      error: `Failed to acquire lock for key "a"`,
    })
    expect(await provider.release("a", { ownerId: "me" })).toBe(false)
    expect(await provider.release("a", { ownerId })).toBe(true)

    await provider.releaseAll({ ownerId: "me" })
    expect(await held()).toEqual({ b: ownerId })
    await provider.releaseAll({ ownerId })
    expect(await held()).toEqual({})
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
      await redis.set(`${prefix}c`, "other")
      let otherIsIn = true
      const job = jest.fn(async () => {
        expect(otherIsIn).toBe(false)
        expect(Object.keys(await held())).toEqual(["a", "b", "c"])
        return "done"
      })
      const running = outcome(
        caller().execute(["a", "b", "c"], job, { expire: 1, timeout: 10 })
      )
      await until(async () => "b" in (await held()))

      // Its lease was gone, and somebody else came.
      await redis.set(`${prefix}a`, "somebody")
      await redis.del(`${prefix}c`)
      // It lets the others go while it waits for the first again, and not only
      // when their lease ends.
      await setTimeout(550)
      expect(await held()).toEqual({ a: "somebody" })
      await setTimeout(1000)
      expect(job).not.toHaveBeenCalled()

      otherIsIn = false
      await redis.del(`${prefix}a`)
      expect(await running).toEqual({ value: "done" })
      expect(job).toHaveBeenCalledTimes(1)
      expect(await held()).toEqual({})
    })
  })

  it("knows a key with no owner isn't its own any more", async () => {
    await redis.set(`${prefix}b`, "other")
    const running = caller().acquire(["a", "b"], {
      expire: 1,
      awaitQueue: true,
    })
    await until(async () => "a" in (await held()))

    // Its lease was gone, and somebody else came, with no owner either.
    await redis.del(`${prefix}a`)
    const somebody = caller()
    await somebody.acquire("a")
    await redis.del(`${prefix}b`)
    await setTimeout(1500)
    // Neither renewed nor let go: it has no lease.
    expect(await redis.pttl(`${prefix}a`)).toBe(-1)

    expect(await somebody.release("a")).toBe(true)
    await running
    expect(await held()).toEqual({ a: "*", b: "*" })
  })

  it("releases all of an owner, and of nobody else", async () => {
    const provider = caller()
    await provider.acquire(["a", "b"], { ownerId: "me" })
    await provider.acquire("b", { ownerId: "me" })
    await provider.acquire("c")

    await provider.releaseAll({ ownerId: "me" })
    expect(await held()).toEqual({ c: "*" })
    await provider.releaseAll()
    expect(await held()).toEqual({})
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
