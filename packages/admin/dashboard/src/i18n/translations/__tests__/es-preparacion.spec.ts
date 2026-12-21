import { describe, expect, it } from "vitest"

import es from "../es.json"

const texts = (node: unknown, path = ""): [string, string][] =>
  typeof node === "string"
    ? [[path, node]]
    : Object.entries(node as Record<string, unknown>).flatMap(([key, value]) =>
        texts(value, path ? `${path}.${key}` : key)
      )

describe("Spanish words for a fulfillment", () => {
  it("says preparar and preparación, never cumplir or cumplimiento", () => {
    const wrong = texts(es).filter(([, text]) =>
      /cumplimiento|cumplir|cumplid[oa]s?/i.test(text)
    )

    expect(wrong).toEqual([])
  })
})
