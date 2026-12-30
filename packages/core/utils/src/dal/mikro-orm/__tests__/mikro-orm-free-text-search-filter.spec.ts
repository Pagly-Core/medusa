import { MikroORM } from "@medusajs/deps/mikro-orm/core"
import { defineConfig } from "@medusajs/deps/mikro-orm/postgresql"
import { SearchableEntity1, SearchableEntity2 } from "../__fixtures__/utils"
import { MAX_FORGIVING_WORDS, writtenLike } from "../free-text-condition"
import { mikroOrmFreeTextSearchFilterOptionsFactory } from "../mikro-orm-free-text-search-filter"

describe("mikroOrmFreeTextSearchFilterOptionsFactory", () => {
  let orm

  beforeEach(async () => {
    orm = await MikroORM.init(
      defineConfig({
        entities: [SearchableEntity1, SearchableEntity2],
        user: "postgres",
        password: "",
        dbName: "test",
        connect: false,
      })
    )
  })

  it("should return a filter function that filters entities based on the free text search value", async () => {
    const entityManager = orm.em.fork()
    const freeTextSearchValue = "search"

    let filterConstraints = mikroOrmFreeTextSearchFilterOptionsFactory(
      SearchableEntity1.name
    ).cond(
      {
        value: freeTextSearchValue,
        fromEntity: SearchableEntity1.name,
      },
      "read",
      entityManager
    )

    expect(filterConstraints).toEqual({
      $or: [
        {
          searchableField: writtenLike(freeTextSearchValue),
        },
        {
          entity2: {
            $or: [
              {
                searchableField: writtenLike(freeTextSearchValue),
              },
            ],
          },
        },
      ],
    })

    filterConstraints = mikroOrmFreeTextSearchFilterOptionsFactory(
      SearchableEntity2.name
    ).cond(
      {
        value: freeTextSearchValue,
        fromEntity: SearchableEntity2.name,
      },
      "read",
      entityManager
    )

    expect(filterConstraints).toEqual({
      $or: [
        {
          searchableField: writtenLike(freeTextSearchValue),
        },
      ],
    })
  })

  it("should return a tokenized filter when multiple words are provided", async () => {
    const entityManager = orm.em.fork()
    const freeTextSearchValue = "John Doe"

    const filterConstraints = mikroOrmFreeTextSearchFilterOptionsFactory(
      SearchableEntity1.name
    ).cond(
      {
        value: freeTextSearchValue,
        fromEntity: SearchableEntity1.name,
      },
      "read",
      entityManager
    )

    expect(filterConstraints).toEqual({
      $and: [
        {
          $or: [
            {
              searchableField: writtenLike("John"),
            },
            {
              entity2: {
                $or: [
                  {
                    searchableField: writtenLike("John"),
                  },
                ],
              },
            },
          ],
        },
        {
          $or: [
            {
              searchableField: writtenLike("Doe"),
            },
            {
              entity2: {
                $or: [
                  {
                    searchableField: writtenLike("Doe"),
                  },
                ],
              },
            },
          ],
        },
      ],
    })
  })

  it("should return an empty object when only whitespace is provided", async () => {
    const entityManager = orm.em.fork()
    const freeTextSearchValue = "   "

    const filterConstraints = mikroOrmFreeTextSearchFilterOptionsFactory(
      SearchableEntity1.name
    ).cond(
      {
        value: freeTextSearchValue,
        fromEntity: SearchableEntity1.name,
      },
      "read",
      entityManager
    )

    expect(filterConstraints).toEqual({})
  })

  it("should match as typed a search with more words than Postgres keeps patterns for", async () => {
    const words = Array.from(
      { length: MAX_FORGIVING_WORDS + 1 },
      (_, index) => `árbol${index}`
    )

    const { $and } = mikroOrmFreeTextSearchFilterOptionsFactory(
      SearchableEntity2.name
    ).cond(
      { value: words.join(" "), fromEntity: SearchableEntity2.name },
      "read",
      orm.em.fork()
    ) as any

    expect($and).toEqual(
      words.map((word) => ({
        $or: [{ searchableField: { $ilike: `%${word}%` } }],
      }))
    )
  })
})
