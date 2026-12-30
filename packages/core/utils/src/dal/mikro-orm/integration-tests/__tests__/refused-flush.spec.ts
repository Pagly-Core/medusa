import {
  Entity,
  EntityManager,
  MikroORM,
  PrimaryKey,
  Property,
} from "@medusajs/deps/mikro-orm/core"
import { dropDatabase } from "pg-god"
import { promiseAll } from "../../../../common"
import { mikroOrmCreateConnection } from "../../mikro-orm-create-connection"
import { mikroOrmBaseRepositoryFactory } from "../../mikro-orm-repository"
import { getDatabaseURL, pgGodCredentials } from "../__fixtures__/database"

const dbName = "mikroorm-refused-flush-integration-1"

jest.setTimeout(60000)

@Entity()
class Shelf {
  @PrimaryKey()
  id: string

  @Property()
  title: string
}

/**
 * Pagly: writes started together in one transaction wait for each other's
 * flush. When the database refuses one, the others have to end too: a write
 * that never does keeps the transaction, and its connection, open for good.
 */
describe("a flush the database refuses", () => {
  const ShelfRepository = mikroOrmBaseRepositoryFactory(Shelf as any)
  let orm: MikroORM
  let repository: InstanceType<typeof ShelfRepository>

  beforeAll(async () => {
    await dropDatabase(
      { databaseName: dbName, errorIfNonExist: false },
      pgGodCredentials
    )
    orm = (await mikroOrmCreateConnection(
      { clientUrl: getDatabaseURL(dbName) },
      [Shelf],
      ""
    )) as unknown as MikroORM
    const generator = orm.getSchemaGenerator()
    await generator.ensureDatabase()
    await generator.createSchema()
    repository = new ShelfRepository({ manager: orm.em.fork() })
  })

  /** A second shelf with its id is what the database refuses. */
  const TAKEN = { id: "taken", title: "a second one" }
  beforeEach(async () => {
    const connection = orm.em.getConnection()
    await connection.execute(`delete from "shelf"`)
    await connection.execute(
      `insert into "shelf" ("id", "title") values ('taken', 'first')`
    )
  })

  afterAll(async () => {
    // One that never ends would keep the pool from closing.
    void orm.close(true)
  })

  /** What it comes to, or that it hadn't ended in five seconds. */
  const settle = async (run: Promise<unknown>) => {
    let timer: NodeJS.Timeout | undefined
    const result = await Promise.race([
      run.then(
        () => "done",
        (e: Error) => e.message
      ),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve("never ended"), 5000)
      }),
    ])
    clearTimeout(timer)
    return result
  }

  const titles = async () =>
    (
      await orm.em
        .getConnection()
        .execute(`select "title" from "shelf" order by "title"`)
    ).map(({ title }) => title)

  /** Creates each and reads, all at once: every read flushes what is pending. */
  const writeTogether = async (
    manager: EntityManager,
    shelves: { id: string; title: string }[]
  ) => {
    const context = { transactionManager: manager }
    await promiseAll(
      shelves.map(async (shelf) => {
        await repository.create([shelf], context)
        await repository.find({ where: {} }, context)
      })
    )
  }

  it("ends every write that waited for it, with its error, and frees the connection", async () => {
    const result = await settle(
      repository.transaction((manager: EntityManager) =>
        writeTogether(manager, [
          TAKEN,
          { id: "2", title: "second" },
          { id: "3", title: "third" },
        ])
      )
    )

    expect(result).toMatch(/already exists/)
    expect(await titles()).toEqual(["first"])
    const open = await orm.em
      .getConnection()
      .execute(
        `select "state" from pg_stat_activity where datname = current_database() and state like 'idle in transaction%'`
      )
    expect(open).toEqual([])
  })

  it("gives each of them the error of the one refused, not one of its own", async () => {
    const manager = orm.em.fork()
    const shelf = manager.create(Shelf, TAKEN)

    const results = await manager
      .transactional(async (transaction) => {
        transaction.persist(shelf)
        const ends = await Promise.all(
          [1, 2, 3].map(() => settle(transaction.flush()))
        )
        throw Object.assign(new Error("undo"), { ends })
      })
      .catch((e) => e.ends)

    const refused = expect.stringContaining("duplicate key")
    expect(results).toEqual([refused, refused, refused])
  })

  it("changes nothing for writes the database takes", async () => {
    const result = await settle(
      repository.transaction((manager: EntityManager) =>
        writeTogether(manager, [
          { id: "2", title: "second" },
          { id: "3", title: "third" },
        ])
      )
    )

    expect(result).toEqual("done")
    expect(await titles()).toEqual(["first", "second", "third"])
  })

  it("goes on working with the same manager afterwards", async () => {
    const manager = orm.em.fork()
    manager.persist(manager.create(Shelf, TAKEN))
    const results = await Promise.all([1, 2].map(() => settle(manager.flush())))
    const refused = expect.stringContaining("duplicate key")
    expect(results).toEqual([refused, refused])

    manager.clear()
    manager.persist(manager.create(Shelf, { id: "2", title: "second" }))
    expect(await settle(manager.flush())).toEqual("done")
    expect(await titles()).toEqual(["first", "second"])
  })
})
