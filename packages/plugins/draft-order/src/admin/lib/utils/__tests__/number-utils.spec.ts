import { describe, expect, it } from "vitest"

import { customAmountOf } from "../number-utils"

describe("customAmountOf", () => {
  it.each([
    [0, 0],
    ["0", 0],
    ["12.5", 12.5],
    [122, 122],
    ["", undefined],
    [undefined, undefined],
  ])("reads %j as %j", (value, amount) => {
    expect(customAmountOf(value)).toBe(amount)
  })
})
