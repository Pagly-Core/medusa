import { Logger } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { Queue } from "bullmq"
import Redis from "ioredis"
import { setTimeout } from "timers/promises"
import { ulid } from "ulid"
import { RedisDistributedTransactionStorage } from "../../src/utils/workflow-orchestrator-storage"
import { TestDatabase } from "../utils"

jest.setTimeout(20000)

const redisUrl = process.env.REDIS_URL || "redis://localhost:6379"

/**
 * Several servers share one queue of scheduled jobs. The workflow registry is
 * global to a process, so a server is a storage whose orchestrator only knows
 * the jobs it is given.
 */
describe("Scheduled jobs shared by several servers", () => {
  let jobQueueName: string
  let queue: Queue
  let connections: Redis[]
  let servers: RedisDistributedTransactionStorage[]

  // The module's loader hands the storage connections that are already open.
  const connect = async () => {
    const connection = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: null,
    })
    await connection.connect()
    connections.push(connection)
    return connection
  }

  const createServer = async (knownJobs: string[]) => {
    const logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      debug: jest.fn(),
    }
    const storage = new RedisDistributedTransactionStorage({
      workflowExecutionService: { delete: jest.fn() } as any,
      redisConnection: await connect(),
      redisWorkerConnection: await connect(),
      redisQueueName: `${jobQueueName}-main`,
      redisJobQueueName: jobQueueName,
      redisMainQueueOptions: {},
      redisMainWorkerOptions: {},
      redisJobQueueOptions: {},
      redisJobWorkerOptions: {},
      redisCleanerQueueOptions: {},
      redisCleanerWorkerOptions: {},
      logger: logger as unknown as Logger,
      isWorkerMode: true,
    })
    const run = jest.fn(async (jobId: string) => {
      if (!knownJobs.includes(jobId)) {
        throw new MedusaError(
          MedusaError.Types.NOT_FOUND,
          `Workflow with id "${jobId}" not found.`
        )
      }
    })
    storage.setWorkflowOrchestratorService({ run })
    servers.push(storage)

    return { storage, run, logger }
  }

  const waitForRun = async (run: jest.Mock, jobId: string, times = 1) => {
    const deadline = Date.now() + 5000
    while (run.mock.calls.filter(([id]) => id === jobId).length < times) {
      if (Date.now() > deadline) {
        throw new Error(`The server did not pick up ${jobId} ${times} time(s)`)
      }
      await setTimeout(20)
    }
  }

  const scheduledKeys = async () =>
    (await queue.getRepeatableJobs()).map((job) => job.key)

  beforeEach(async () => {
    await TestDatabase.clearTables()
    connections = []
    servers = []
    jobQueueName = `medusa-workflows-jobs-${ulid()}`
    queue = new Queue(jobQueueName, { connection: await connect() })
  })

  afterEach(async () => {
    for (const server of servers) {
      await server.onApplicationPrepareShutdown()
      await server.onApplicationShutdown()
    }
    await queue.close()
    connections.forEach((connection) => connection.disconnect())
    await TestDatabase.clearTables()
  })

  it("should keep a job that a newer server registered, and run it there", async () => {
    const outgoing = await createServer([])
    await outgoing.storage.onApplicationStart()

    const incoming = await createServer(["new-job"])
    await incoming.storage.schedule("new-job", { interval: 500 })

    // BullMQ creates the second run from the first, with the same data.
    await waitForRun(outgoing.run, "new-job", 2)
    // Waits for the run in progress, so the server is done with the job.
    await outgoing.storage.onApplicationPrepareShutdown()

    expect(await scheduledKeys()).toEqual(["schedule_new-job"])
    expect(outgoing.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("new-job")
    )

    await incoming.storage.onApplicationStart()
    await waitForRun(incoming.run, "new-job")
  })

  it("should remove a retired job, registered before the server started", async () => {
    const previous = await createServer(["retired-job", "kept-job"])
    await previous.storage.schedule("retired-job", { interval: 500 })
    await previous.storage.schedule("kept-job", { interval: 500 })
    await setTimeout(5)

    const current = await createServer(["kept-job"])
    await current.storage.schedule("kept-job", { interval: 500 })
    await current.storage.onApplicationStart()

    await waitForRun(current.run, "retired-job")
    await waitForRun(current.run, "kept-job")
    await current.storage.onApplicationPrepareShutdown()

    expect(await scheduledKeys()).toEqual(["schedule_kept-job"])
  })

  it("should remove an unknown job that carries no registration time", async () => {
    await queue.add(
      "schedule",
      { jobId: "old-job", schedulerOptions: { interval: 500 } },
      { repeat: { every: 500, key: "schedule_old-job" } }
    )

    const current = await createServer([])
    await current.storage.onApplicationStart()

    await waitForRun(current.run, "old-job")
    await current.storage.onApplicationPrepareShutdown()

    expect(await scheduledKeys()).toEqual([])
  })
})
