import { asUnread } from "@medusajs/ui"
import { describe, expect, it } from "vitest"

import { makeProduct, makeVariant } from "../__fixtures__/product"
import {
  addOption,
  addValues,
  changeOf,
  dropOption,
  dropValue,
  fillMissing,
  isDirty,
  missingCombinations,
  nextValues,
  problemsOf,
  refreshed,
  renameValue,
  setCells,
  skipRow,
  splitValues,
  startDraft,
  titleOption,
  typedValues,
  whatGoes,
  type DraftFacts,
  type VariantDraft,
} from "../variant-draft"

const SIZES = ["18", "20"]
const METALS = ["Plata", "Oro"]
const option = (id: string, title: string, values: string[]) => ({
  id,
  title,
  values: values.map((value, rank) => ({ id: `val_${value}`, value, rank })),
})
const uyu = (amount: number) => [{ amount, currency_code: "uyu", rules: {} }]
const ring = (
  over: (size: string, metal: string) => Record<string, unknown> = () => ({})
): DraftFacts => ({
  product: makeProduct({
    options: [option("t", "Talle", SIZES), option("m", "Metal", METALS)],
  }),
  currency: "uyu",
  variants: SIZES.flatMap((size) =>
    METALS.map((metal) =>
      makeVariant(null, null, {
        id: `${size}-${metal}`,
        title: `${size} / ${metal}`,
        prices: uyu(metal === "Oro" ? 68900 : 12900),
        options: [
          { option_id: "t", value: size },
          { option_id: "m", value: metal },
        ],
        ...over(size, metal),
      })
    )
  ),
})
const facts = ring()
const start = startDraft(facts)
const with22 = addValues(start, facts, "t", "22")!

describe("the variants card's draft", () => {
  it("starts clean, with what the product has", () => {
    expect(isDirty(start)).toBe(false)
    expect(start.options.map((o) => o.values.map((v) => v.text))).toEqual([
      SIZES,
      METALS,
    ])
    expect(missingCombinations(start, facts)).toEqual([])
  })

  it("makes a new value's variants, each with its siblings' price", () => {
    expect(isDirty(with22)).toBe(true)
    expect(with22.rows).toMatchObject([
      {
        values: { t: "22", m: "Plata" },
        price: "12900",
        like: "20-Plata",
        counted: true,
      },
      { values: { t: "22", m: "Oro" }, price: "68900", like: "20-Oro" },
    ])
  })

  it("leaves the price empty when the siblings differ", () => {
    const uneven = ring((size, metal) =>
      metal === "Plata" ? { prices: uyu(size === "18" ? 100 : 200) } : {}
    )
    const draft = addValues(startDraft(uneven), uneven, "t", "22")!
    expect(draft.rows.map((row) => row.price)).toEqual(["", "68900"])
  })

  it("counts no units when its sibling doesn't", () => {
    const loose = ring(() => ({ manage_inventory: false }))
    expect(
      addValues(startDraft(loose), loose, "t", "22")!.rows[0].counted
    ).toBe(false)
  })

  it("takes a pasted list once each, numbers in order", () => {
    expect(splitValues("36,5, 37\n38;39\t")).toEqual(["36,5", "37", "38", "39"])
    const draft = addValues(start, facts, "t", "9,5, 22, 20, 22")!
    expect(draft.options[0].values.map((v) => v.text)).toEqual([
      "9,5",
      "18",
      "20",
      "22",
    ])
    expect(draft.rows).toHaveLength(4)
    expect(addValues(start, facts, "m", "PLATA")).toBe(start)
  })

  // The save puts them in order by the same rule, with these same cases in its
  // spec (pagly-app, lib/variant-edits/plan.spec.ts): change both or neither.
  it.each([
    ["1.000", ["500", "750"], ["500", "750", "1.000"]],
    ["1.000", ["0.750", "2"], ["0.750", "1.000", "2"]],
    ["1.000", ["2,5", "500"], ["2,5", "500", "1.000"]],
    ["1", ["1,5", "1,250"], ["1", "1,250", "1,5"]],
    ["20", ["1.500", "0,125"], ["0,125", "20", "1.500"]],
  ])("puts %s in its place among %j", (added, had, order) => {
    const [size, ...others] = start.options
    const values = had.map((text, at) => ({ id: `v${at}`, text, was: text }))
    const draft = { ...start, options: [{ ...size, values }, ...others] }
    expect(
      addValues(draft, facts, "t", added)!.options[0].values.map((v) => v.text)
    ).toEqual(order)
  })

  it("suggests the next numbers of a series only", () => {
    expect(nextValues(start.options[0])).toEqual(["22", "24"])
    expect(nextValues(start.options[1])).toEqual([])
  })

  it("adds nothing past a thousand variants", () => {
    const many = Array.from({ length: 500 }, (_, i) => `t${i}`).join(";")
    expect(addValues(start, facts, "t", many)).toBeNull()
  })

  it("leaves a combination out, and offers it again", () => {
    const less = skipRow(with22, with22.rows[1].key)
    expect(less.rows).toHaveLength(1)
    expect(missingCombinations(less, facts)).toEqual([{ t: "22", m: "Oro" }])
    expect(fillMissing(less, facts).rows).toHaveLength(2)
  })

  it("gives the ones left out their price, whichever option comes first", () => {
    const priced = (fresh: DraftFacts) => {
      const gone = {
        ...fresh,
        variants: fresh.variants.filter(({ id }) => id !== "20-Oro"),
      }
      return fillMissing(startDraft(gone), gone).rows.map((row) => row.price)
    }
    // 18 / Oro says it; 20 / Plata, one of its size, says another.
    const three = {
      ...facts,
      product: makeProduct({
        options: [
          option("t", "Talle", ["16", ...SIZES]),
          option("m", "Metal", METALS),
        ],
      }),
      variants: [
        ...METALS.map((metal) => ({
          ...facts.variants.find(({ id }) => id === `18-${metal}`)!,
          id: `16-${metal}`,
          options: [
            { option_id: "t", value: "16" },
            { option_id: "m", value: metal },
          ],
        })),
        ...facts.variants,
      ],
    }
    expect(priced(three)).toEqual(["68900"])
    expect(
      priced({
        ...three,
        product: {
          ...three.product,
          options: [...(three.product.options ?? [])].reverse(),
        },
      })
    ).toEqual(["68900"])
    // One neighbour each way, and they differ: nobody can tell.
    expect(priced(facts)).toEqual([""])
  })

  it("takes a new value back with its variants", () => {
    expect(isDirty(dropValue(with22, facts, "t", "22"))).toBe(false)
  })

  it("follows its siblings' price while nobody typed another", () => {
    const [first] = with22.rows
    const typed = setCells(with22, [first.key], { price: "100" })
    const dearer = ring((_, metal) => ({
      prices: uyu(metal === "Oro" ? 70000 : 13000),
    }))
    expect(refreshed(typed, facts)).toBe(typed)
    expect(refreshed(typed, dearer).rows.map((row) => row.price)).toEqual([
      "100",
      "70000",
    ])
    const gone = {
      ...dearer,
      variants: dearer.variants.filter(({ id }) => id !== "20-Oro"),
    }
    expect(refreshed(typed, gone).rows[1]).toMatchObject({ like: "18-Oro" })
    // The one it was told by is not an option of the draft any more.
    const engraved = addValues(
      titleOption(addOption(start), "new_1", "Grabado"),
      facts,
      "new_1",
      "Sin; Con"
    )!
    const dropped = dropOption(engraved, "new_1")
    expect(refreshed(dropped, dearer).rows).toEqual([])
  })

  it("removes a value with its variants, and says what goes", () => {
    expect(whatGoes(start, facts, "t", "18")).toEqual({
      variants: 2,
      units: 10,
    })
    const draft = dropValue(with22, facts, "t", "18")
    expect(changeOf(draft, facts)).toMatchObject({
      options: [{ option_id: "t", add: ["22"], remove: ["val_18"] }],
      remove_variants: ["18-Plata", "18-Oro"],
    })
  })

  it("renames a value, on the rows being added too", () => {
    const draft = renameValue(with22, "m", "Oro", "Oro 18k")
    expect(draft.rows[1].values.m).toBe("Oro 18k")
    expect(changeOf(draft, facts)).toMatchObject({
      options: [
        { option_id: "t", add: ["22"] },
        { option_id: "m", rename: [{ id: "val_Oro", value: "Oro 18k" }] },
      ],
    })
    expect(renameValue(start, "m", "Oro", " plata ")).toBe(start)
    expect(renameValue(start, "m", "Oro", " ")).toBe(start)
    // Back to its own name: nothing changed.
    expect(
      isDirty(renameValue(renameValue(start, "m", "Oro", "X"), "m", "X", "Oro"))
    ).toBe(false)
  })

  it("adds an option: the variants there take its first value, the next ones make theirs", () => {
    const blank = addOption(start)
    const id = blank.options[2].id
    const titled = titleOption(blank, id, "Grabado")
    const first = addValues(titled, facts, id, "Sin grabado")!
    expect(first.rows).toEqual([])
    const both = addValues(first, facts, id, "Con grabado")!
    expect(both.rows).toHaveLength(4)
    expect(both.rows[0]).toMatchObject({ price: "12900", like: "18-Plata" })
    const change = changeOf(both, facts)
    expect(change.new_options).toEqual([
      { title: "Grabado", values: ["Sin grabado", "Con grabado"] },
    ])
    expect(change.create![0].options).toEqual({
      Talle: "18",
      Metal: "Plata",
      Grabado: "Con grabado",
    })
    expect(isDirty(dropOption(both, id))).toBe(false)
  })

  it("starts from a product in one version", () => {
    const one: DraftFacts = {
      ...facts,
      product: makeProduct({ options: [] }),
      variants: [makeVariant(null, null, { id: "only" })],
    }
    const blank = addOption(startDraft(one))
    const id = blank.options[0].id
    const draft = addValues(titleOption(blank, id, "Talle"), one, id, "S, M")!
    expect(draft.rows).toMatchObject([
      { values: { [id]: "M" }, like: "only", price: "1290" },
    ])
    expect(changeOf(draft, one).create).toEqual([
      { options: { Talle: "M" }, like: "only", stock: 0 },
    ])
  })

  it("sends a price only when it is not the sibling's", () => {
    const typed = setCells(with22, [with22.rows[1].key], {
      price: "70000",
      sku: " UMB-OR-22 ",
      stock: "3",
    })
    expect(changeOf(typed, facts).create).toEqual([
      { options: { Talle: "22", Metal: "Plata" }, like: "20-Plata", stock: 0 },
      {
        options: { Talle: "22", Metal: "Oro" },
        like: "20-Oro",
        price: { currency_code: "uyu", amount: 70000 },
        sku: "UMB-OR-22",
        stock: 3,
      },
    ])
  })

  it("puts sizes in their place again when one goes or comes back", () => {
    const sizes = (draft: VariantDraft) =>
      draft.options[0].values.map((v) => v.text)
    const add = (draft: VariantDraft, text: string) =>
      addValues(draft, facts, "t", text)!
    // Without "0.750", "1.000" is a thousand again.
    const litres = add(add(start, "0.750"), "1.000")
    expect(sizes(litres)).toEqual(["0.750", "1.000", "18", "20"])
    expect(sizes(dropValue(litres, facts, "t", "0.750"))).toEqual([
      "18",
      "20",
      "1.000",
    ])
    const without18 = dropValue(add(start, "19"), facts, "t", "18")
    expect(sizes(add(without18, "18"))).toEqual(["18", "19", "20"])
    // Two that are one size: the saved one first, as when saved.
    const alike = dropValue(add(start, "18.0"), facts, "t", "18")
    expect(sizes(add(alike, "18"))).toEqual(["18", "18.0", "20"])
  })

  it("puts back a value taken away, with its variants, when it is typed again", () => {
    const back = addValues(
      dropValue(start, facts, "t", "18"),
      facts,
      "t",
      "18"
    )!
    expect(isDirty(back)).toBe(false)
    // One of its variants goes for another reason too: it stays gone.
    const both = dropValue(
      dropValue(start, facts, "t", "18"),
      facts,
      "m",
      "Oro"
    )
    expect(
      changeOf(addValues(both, facts, "t", "18")!, facts).remove_variants
    ).toEqual(["18-Oro", "20-Oro"])
  })

  it("takes what is done of a list while it is typed", () => {
    expect(typedValues("22")).toEqual({ done: "", rest: "22" })
    expect(typedValues("Plata, ")).toEqual({ done: "Plata", rest: "" })
    expect(typedValues("22, 24, 2")).toEqual({ done: "22, 24", rest: "2" })
    // It may be half a size: 36,5.
    expect(typedValues("36,")).toEqual({ done: "", rest: "36," })
    expect(typedValues("36,5")).toEqual({ done: "", rest: "36,5" })
    expect(typedValues("36,3")).toEqual({ done: "36", rest: "3" })
  })

  it("makes a variant like another one when the one it was like is gone from the store", () => {
    const left = {
      ...facts,
      variants: facts.variants.filter(({ id }) => id !== "20-Plata"),
    }
    const [plata] = changeOf(with22, left).create!
    expect(plata.like).toBe("18-Plata")
  })

  it("says what is missing: a price, an option's name or values", () => {
    const none = { prices: [], stocks: [], skus: [], titles: [], values: [] }
    expect(problemsOf(with22, facts)).toBeNull()
    const [row, other] = with22.rows
    expect(
      problemsOf(setCells(with22, [row.key], { price: "" }), facts)
    ).toEqual({
      ...none,
      prices: [row.key],
    })
    // Free is a price; a text with no number in it is neither a price nor units.
    expect(
      problemsOf(setCells(with22, [row.key], { price: "0" }), facts)
    ).toBeNull()
    expect(
      problemsOf(
        setCells(with22, [row.key], {
          price: asUnread("x"),
          stock: asUnread("x"),
        }),
        facts
      )
    ).toEqual({ ...none, prices: [row.key], stocks: [row.key] })
    const blank = addOption(start)
    const id = blank.options[2].id
    expect(problemsOf(blank, facts)).toEqual({
      ...none,
      titles: [id],
      values: [id],
    })
    // A name another option has is not one.
    expect(
      problemsOf(titleOption(blank, id, "talle"), facts)?.titles
    ).toHaveLength(1)
    // A code once: not another new row's, nor a variant's that stays.
    const coded = setCells(with22, [row.key, other.key], { sku: "A-1" })
    expect(problemsOf(coded, facts)?.skus).toEqual([row.key, other.key])
    const saved = ring((size, metal) => ({ sku: `${size}-${metal}` }))
    const taken = setCells(with22, [row.key], { sku: "18-Oro" })
    expect(problemsOf(taken, saved)?.skus).toEqual([row.key])
    expect(problemsOf(dropValue(taken, saved, "t", "18"), saved)).toBeNull()
  })
})
