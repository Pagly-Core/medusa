import { describe, expect, it } from "vitest"

import {
  DELIVERY_ESTIMATE_KEY,
  DELIVERY_ESTIMATE_LIMITS,
  deliveryEstimateChanged,
  deliveryEstimateCreateMetadata,
  deliveryEstimateFormValues,
  deliveryEstimateFromForm,
  deliveryEstimateMetadata,
  deliveryEstimateOf,
  deliveryEstimateProblems,
} from "../delivery-estimate"

/**
 * Pagly: a shipping option's delivery estimate, a copy of
 * `@pagly/assistant-contract`'s `delivery-estimate.ts`. These pin the copy
 * to the contract, which keeps it under "delivery", up to 60 business days.
 */
const ERRORS = "stockLocations.shippingOptions.fields.delivery.errors"

const values = (min = "", max = "", cutoff = "", saturday = false) => ({
  delivery_min_days: min,
  delivery_max_days: max,
  delivery_cutoff: cutoff,
  delivery_saturday: saturday,
})

describe("the delivery estimate copy", () => {
  it("keeps the contract's key and limits", () => {
    expect(DELIVERY_ESTIMATE_KEY).toBe("delivery")
    expect(DELIVERY_ESTIMATE_LIMITS).toEqual({ days: 60 })
  })

  it("reads what the contract writes, and nothing it wouldn't", () => {
    expect(
      deliveryEstimateOf({
        delivery: { min_days: 1, max_days: 3, cutoff: "14:00" },
      })
    ).toEqual({
      min_days: 1,
      max_days: 3,
      cutoff: "14:00",
    })
    expect(
      deliveryEstimateOf({
        delivery: { min_days: 1, max_days: 3, cutoff: "2pm" },
      })
    ).toEqual({
      min_days: 1,
      max_days: 3,
    })
    for (const delivery of [
      { min_days: 3, max_days: 1 },
      { min_days: 1, max_days: 61 },
      { min_days: 1 },
      "1-3",
      null,
    ]) {
      expect(deliveryEstimateOf({ delivery })).toBeNull()
    }
    expect(deliveryEstimateOf(null)).toBeNull()
  })

  it("writes the estimate under the key, or removes the key", () => {
    expect(
      deliveryEstimateMetadata({ min_days: 0, max_days: 0, cutoff: "14:00" })
    ).toEqual({
      delivery: { min_days: 0, max_days: 0, cutoff: "14:00" },
    })
    expect(deliveryEstimateMetadata(null)).toEqual({ delivery: "" })
    expect(() =>
      deliveryEstimateMetadata({ min_days: 3, max_days: 1 })
    ).toThrow()
    expect(() =>
      deliveryEstimateMetadata({ min_days: 0, max_days: 1 })
    ).toThrow()
  })

  // Pagly code review: with no time to order by, "arrives today" held until midnight.
  it("reads nothing that may arrive the same day without a time to order by", () => {
    expect(
      deliveryEstimateOf({ delivery: { min_days: 0, max_days: 0 } })
    ).toBeNull()
    expect(
      deliveryEstimateOf({
        delivery: { min_days: 0, max_days: 2, cutoff: "2pm" },
      })
    ).toBeNull()
  })
})

describe("the delivery estimate fields", () => {
  it("start from the option's estimate, empty without one", () => {
    expect(
      deliveryEstimateFormValues({
        delivery: { min_days: 1, max_days: 3, cutoff: "14:00" },
      })
    ).toEqual(values("1", "3", "14:00"))
    expect(
      deliveryEstimateFormValues({ delivery: { min_days: 2, max_days: 2 } })
    ).toEqual(values("2", "2"))
    expect(deliveryEstimateFormValues({ color: "red" })).toEqual(values())
    expect(deliveryEstimateFormValues(null)).toEqual(values())
  })

  it("make no estimate when empty", () => {
    expect(deliveryEstimateProblems(values())).toEqual({})
    expect(deliveryEstimateFromForm(values())).toBeNull()
    expect(deliveryEstimateFromForm(values(" ", " "))).toBeNull()
  })

  it("make a range, a single day when only one end is filled in, and keep the time to order by", () => {
    expect(deliveryEstimateFromForm(values("1", "3"))).toEqual({
      min_days: 1,
      max_days: 3,
    })
    expect(deliveryEstimateFromForm(values("2", ""))).toEqual({
      min_days: 2,
      max_days: 2,
    })
    expect(deliveryEstimateFromForm(values("", "4"))).toEqual({
      min_days: 4,
      max_days: 4,
    })
    expect(deliveryEstimateFromForm(values(" 0 ", "0", "14:00"))).toEqual({
      min_days: 0,
      max_days: 0,
      cutoff: "14:00",
    })
  })

  it("refuse days that aren't whole numbers from 0 to 60", () => {
    for (const bad of ["-1", "1.5", "61", "uno"]) {
      expect(deliveryEstimateProblems(values(bad, "3"))).toEqual({
        delivery_min_days: `${ERRORS}.days`,
      })
      expect(deliveryEstimateProblems(values("1", bad))).toEqual({
        delivery_max_days: `${ERRORS}.days`,
      })
    }
  })

  it("refuse a last day before the first", () => {
    expect(deliveryEstimateProblems(values("3", "1"))).toEqual({
      delivery_max_days: `${ERRORS}.order`,
    })
  })

  it("refuse a time to order by that isn't one, or one with no days", () => {
    expect(deliveryEstimateProblems(values("1", "2", "25:00"))).toEqual({
      delivery_cutoff: `${ERRORS}.cutoff`,
    })
    expect(deliveryEstimateProblems(values("", "", "14:00"))).toEqual({
      delivery_cutoff: `${ERRORS}.cutoffWithoutDays`,
    })
    // Pagly code review: an hour typed without its minutes.
    expect(deliveryEstimateProblems(values("1", "2", "14"))).toEqual({
      delivery_cutoff: `${ERRORS}.cutoff`,
    })
  })

  it("take a time to order by with a one-digit hour", () => {
    expect(deliveryEstimateProblems(values("1", "2", "9:30"))).toEqual({})
    expect(deliveryEstimateFromForm(values("1", "2", "9:30"))).toEqual({
      min_days: 1,
      max_days: 2,
      cutoff: "09:30",
    })
  })

  it("ask the same day for its time to order by", () => {
    expect(deliveryEstimateProblems(values("0", "0"))).toEqual({
      delivery_cutoff: `${ERRORS}.sameDayCutoff`,
    })
    expect(deliveryEstimateProblems(values("", "0"))).toEqual({
      delivery_cutoff: `${ERRORS}.sameDayCutoff`,
    })
    expect(deliveryEstimateProblems(values("0", "2", "12:00"))).toEqual({})
  })
})

describe("a new option's metadata", () => {
  it("holds the estimate the fields make", () => {
    expect(deliveryEstimateCreateMetadata(values("1", "3", "14:00"))).toEqual({
      delivery: { min_days: 1, max_days: 3, cutoff: "14:00" },
    })
  })

  it("is left out when the fields are empty", () => {
    expect(deliveryEstimateCreateMetadata(values())).toBeUndefined()
  })
})

describe("an option that delivers on Saturdays", () => {
  it("is read and written as the contract keeps it", () => {
    expect(
      deliveryEstimateOf({
        delivery: { min_days: 1, max_days: 2, saturday: true },
      })
    ).toEqual({ min_days: 1, max_days: 2, saturday: true })
    expect(
      deliveryEstimateOf({
        delivery: { min_days: 1, max_days: 2, saturday: "yes" },
      })
    ).toEqual({ min_days: 1, max_days: 2 })
    expect(
      deliveryEstimateMetadata({ min_days: 1, max_days: 2, saturday: true })
    ).toEqual({ delivery: { min_days: 1, max_days: 2, saturday: true } })
  })

  it("starts the switch on, and makes it part of the estimate", () => {
    expect(
      deliveryEstimateFormValues({
        delivery: { min_days: 1, max_days: 2, saturday: true },
      })
    ).toEqual(values("1", "2", "", true))
    expect(deliveryEstimateFromForm(values("1", "2", "", true))).toEqual({
      min_days: 1,
      max_days: 2,
      saturday: true,
    })
  })

  it("goes into a new option's metadata", () => {
    expect(deliveryEstimateCreateMetadata(values("1", "2", "", true))).toEqual({
      delivery: { min_days: 1, max_days: 2, saturday: true },
    })
  })

  it("makes no estimate with the switch on but no days", () => {
    expect(deliveryEstimateFromForm(values("", "", "", true))).toBeNull()
    expect(deliveryEstimateProblems(values("", "", "", true))).toEqual({})
  })

  it("counts as a change", () => {
    expect(
      deliveryEstimateChanged(values("1", "2", "", true), values("1", "2"))
    ).toBe(true)
  })

  // Code review of #133: the switch alone, with no days, erased an estimate the form couldn't read.
  it("is no change with no days to go with it", () => {
    expect(
      deliveryEstimateChanged(values("", "", "", true), values("", ""))
    ).toBe(false)
  })
})
