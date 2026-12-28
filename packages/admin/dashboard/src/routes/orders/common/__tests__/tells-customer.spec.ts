import { describe, expect, it } from "vitest"

import { DEFAULT_FIELDS } from "../../order-detail/constants"
import { tellsCustomer } from "../tells-customer"

describe("whether a change to an order starts by telling the customer", () => {
  it("does, unless the order or the return says not to", () => {
    expect(tellsCustomer({ no_notification: false })).toBe(true)
    expect(tellsCustomer({ no_notification: null }, undefined)).toBe(true)
    expect(tellsCustomer({ no_notification: true })).toBe(false)
    expect(tellsCustomer({}, { no_notification: true })).toBe(false)
  })

  it("is read with the order by the forms that ask it", () => {
    expect(DEFAULT_FIELDS.split(",")).toContain("no_notification")
  })
})
