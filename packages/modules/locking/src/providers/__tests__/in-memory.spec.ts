import { setTimeout } from "node:timers/promises"
import { InMemoryLockingProvider } from "../in-memory"

// Pagly: calls that take several keys, as the Redis provider takes them.
describe("InMemoryLockingProvider - several keys", () => {
  const outcome = (running: Promise<unknown>) =>
    running.catch((error) => error.message)

  it("lets two that ask for them in opposite order in, one after the other", async () => {
    const provider = new InMemoryLockingProvider()
    let inside = 0
    const job = async () => {
      expect(++inside).toBe(1)
      await setTimeout(10)
      inside--
      return "in"
    }
    const run = (keys: string[]) =>
      outcome(provider.execute(keys, job, { timeout: 1 }))

    // Each gets as far as the one that is busy, with one the other needs.
    const holding = provider.execute("m", () => setTimeout(100))
    const both = [run(["a", "m", "z"]), run(["z", "m", "a"])]
    // The provider's own timeout doesn't keep the process up.
    await setTimeout(1500)

    expect(await Promise.all([...both, holding])).toEqual([
      "in",
      "in",
      undefined,
    ])
    // And neither is left locked.
    const after = ["a", "z"].map((key) =>
      outcome(provider.execute(key, async () => "in", { timeout: 1 }))
    )
    await setTimeout(1100)
    expect(await Promise.all(after)).toEqual(["in", "in"])
  })

  it("takes one passed twice once", async () => {
    const provider = new InMemoryLockingProvider()

    // Without an owner: the second one isn't somebody else's.
    expect(await outcome(provider.acquire(["a", "b", "a"]))).toBeUndefined()
    expect(await provider.release(["a", "b", "a"])).toBe(true)
  })

  it("takes nothing when it doesn't wait and one is busy", async () => {
    const provider = new InMemoryLockingProvider()
    await provider.acquire("b", { ownerId: "other" })
    await provider.acquire("a", { ownerId: "me" })
    const refused = `Failed to acquire lock for key "b"`

    expect(
      await outcome(provider.acquire(["0", "a", "b"], { ownerId: "me" }))
    ).toBe(refused)
    expect(await outcome(provider.acquire(["0", "b"]))).toBe(refused)

    expect(await provider.release("0")).toBe(false)
    // What the owner had from before is still its own.
    expect(await provider.release("a", { ownerId: "me" })).toBe(true)
  })

  it("takes one whose lease ended when it doesn't wait", async () => {
    const provider = new InMemoryLockingProvider()
    await provider.acquire("b", { ownerId: "other", expire: 0.02 })
    await setTimeout(40)

    await provider.acquire(["a", "b"], { ownerId: "me" })
    expect(await provider.release(["a", "b"], { ownerId: "me" })).toBe(true)
  })
})
