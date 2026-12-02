import { MedusaContainer } from "@medusajs/framework"
import { asValue, createContainer } from "@medusajs/framework/awilix"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { updateCartsStep } from "../update-carts"

/**
 * An in-memory cart module that behaves like the real one for addresses:
 * `updateCarts` inserts a new `cart_address` row for an address without an
 * id, points the cart at an address given by id, and clears the pointer on
 * null. Every row ever inserted stays in `addresses` until deleted, so a
 * spec can count orphans.
 */
type Row = Record<string, any> & { id: string }
type CartRow = Record<string, any> & {
  id: string
  shipping_address_id: string | null
  billing_address_id: string | null
}

const COLUMNS = [
  "customer_id",
  "company",
  "first_name",
  "last_name",
  "address_1",
  "address_2",
  "city",
  "country_code",
  "province",
  "postal_code",
  "phone",
  "metadata",
]

const blankRow = (id: string): Row =>
  Object.fromEntries([["id", id], ...COLUMNS.map((c) => [c, null])]) as Row

const fakeCartModule = () => {
  let seq = 0
  const addresses = new Map<string, Row>()
  const carts = new Map<string, CartRow>()

  const insert = (data: Record<string, any>) => {
    const id = data.id ?? `caaddr_${++seq}`
    const row = { ...blankRow(id), ...data, id }
    addresses.set(id, row)
    return id
  }

  const withRelations = (cart: CartRow) => ({
    ...cart,
    shipping_address: cart.shipping_address_id
      ? { ...addresses.get(cart.shipping_address_id)! }
      : null,
    billing_address: cart.billing_address_id
      ? { ...addresses.get(cart.billing_address_id)! }
      : null,
  })

  const service = {
    listCarts: jest.fn(async ({ id }: { id: string[] }) =>
      [id].flat().flatMap((cartId) => {
        const cart = carts.get(cartId)
        return cart ? [withRelations(cart)] : []
      })
    ),
    listAddresses: jest.fn(async ({ id }: { id?: string[] } = {}) =>
      [id ?? []]
        .flat()
        .flatMap((addressId) =>
          addresses.has(addressId) ? [{ ...addresses.get(addressId)! }] : []
        )
    ),
    createAddresses: jest.fn(async (data: Record<string, any>[]) =>
      [data].flat().map((d) => ({ ...addresses.get(insert(d))! }))
    ),
    updateAddresses: jest.fn(async (data: Record<string, any>[]) =>
      [data].flat().map((d) => {
        const row = addresses.get(d.id)
        if (!row) {
          throw new Error(`Address ${d.id} not found`)
        }
        const { created_at, updated_at, deleted_at, ...fields } = d
        Object.assign(row, fields)
        return { ...row }
      })
    ),
    deleteAddresses: jest.fn(async (ids: string[] | string) => {
      for (const id of [ids].flat()) {
        addresses.delete(id)
        // The cart's pointers are ON DELETE SET NULL
        for (const cart of carts.values()) {
          for (const fk of ["shipping_address_id", "billing_address_id"]) {
            if (cart[fk] === id) {
              cart[fk] = null
            }
          }
        }
      }
    }),
    updateCarts: jest.fn(async (data: Record<string, any>[]) =>
      data.map((d) => {
        const cart = carts.get(d.id)!
        for (const field of ["shipping_address", "billing_address"]) {
          const fk = `${field}_id`
          // Like the real module, a bare `*_address_id` is not applied
          const value = d[field]
          if (value === undefined) {
            continue
          }
          if (value === null) {
            cart[fk] = null
          } else if (value.id && addresses.has(value.id)) {
            // The service keeps the reference but doesn't update the fields
            cart[fk] = value.id
          } else if (value.id) {
            // An id it doesn't hold is inserted under that id
            cart[fk] = insert(value)
          } else {
            cart[fk] = insert(value)
          }
        }
        for (const key of [
          "email",
          "metadata",
          "region_id",
          "currency_code",
          "customer_id",
          "sales_channel_id",
          "completed_at",
        ]) {
          if (d[key] !== undefined) {
            cart[key] = d[key]
          }
        }
        return withRelations(cart)
      })
    ),
  }

  const seedCart = (
    id: string,
    shipping?: Record<string, any> | null,
    billing?: Record<string, any> | null
  ) => {
    carts.set(id, {
      id,
      region_id: "reg_1",
      currency_code: "uyu",
      email: null,
      metadata: null,
      customer_id: null,
      sales_channel_id: "sc_1",
      completed_at: null,
      shipping_address_id: shipping ? insert(shipping) : null,
      billing_address_id: billing ? insert(billing) : null,
    })
    return withRelations(carts.get(id)!)
  }

  const cartsPointingAt = (addressId: string) =>
    [...carts.values()].filter(
      (c) =>
        c.shipping_address_id === addressId ||
        c.billing_address_id === addressId
    )

  /** Rows no cart points at: personal data left behind. */
  const orphans = () =>
    [...addresses.values()].filter((row) => !cartsPointingAt(row.id).length)

  return { service, addresses, carts, seedCart, orphans, withRelations }
}

const buildContainer = (
  cartModule: Record<string, unknown>,
  logger?: Record<string, unknown>
) => {
  const container = createContainer() as unknown as MedusaContainer
  container.register({
    [Modules.CART]: asValue(cartModule),
    ...(logger ? { [ContainerRegistrationKeys.LOGGER]: asValue(logger) } : {}),
  })
  return container
}

const shopper = {
  first_name: "Ana",
  last_name: "Pérez",
  phone: "099123456",
  address_1: "Bulevar Artigas 1234",
  city: "Montevideo",
  country_code: "uy",
  postal_code: "11300",
}

let workflowSeq = 0
const run = async (container: MedusaContainer, input: any[]) => {
  const workflow = createWorkflow(
    `update-carts-addresses-${++workflowSeq}`,
    (data: any) => new WorkflowResponse(updateCartsStep(data))
  )
  return await workflow(container).run({ input })
}

const runRefused = async (container: MedusaContainer, input: any[]) => {
  const workflow = createWorkflow(
    `update-carts-addresses-refused-${++workflowSeq}`,
    (data: any) => new WorkflowResponse(updateCartsStep(data))
  )
  const { errors } = await workflow(container).run({
    input,
    throwOnError: false,
  })
  return errors.map((e) => e.error?.message)
}

const failAfter = createStep("fail-after-update-carts", async () => {
  throw new Error("a later step failed")
})

const runAndFail = async (container: MedusaContainer, input: any[]) => {
  const workflow = createWorkflow(
    `update-carts-addresses-fail-${++workflowSeq}`,
    (data: any) => {
      const updated = updateCartsStep(data)
      failAfter()
      return new WorkflowResponse(updated)
    }
  )
  const { errors } = await workflow(container).run({
    input,
    throwOnError: false,
  })
  return errors
}

describe("updateCartsStep addresses", () => {
  describe("an address without an id", () => {
    it("repeated saves keep exactly one shipping and one billing row per cart", async () => {
      const cart = fakeCartModule()
      cart.seedCart("cart_1", { country_code: "uy" })
      const container = buildContainer(cart.service)

      for (const street of ["Calle 1", "Calle 2", "Calle 3"]) {
        // "Billing same as shipping": the storefront sends the same object
        const address = { ...shopper, address_1: street }
        await run(container, [
          { id: "cart_1", shipping_address: address, billing_address: address },
        ])
      }

      const saved = cart.carts.get("cart_1")!
      expect(cart.addresses.size).toBe(2)
      expect(cart.orphans()).toEqual([])
      expect(saved.shipping_address_id).not.toBe(saved.billing_address_id)
      expect(cart.addresses.get(saved.shipping_address_id!)).toEqual(
        expect.objectContaining({ address_1: "Calle 3", first_name: "Ana" })
      )
      expect(cart.addresses.get(saved.billing_address_id!)).toEqual(
        expect.objectContaining({ address_1: "Calle 3", first_name: "Ana" })
      )
    })

    it("updates the cart's current row in place, keeping its id", async () => {
      const cart = fakeCartModule()
      const seeded = cart.seedCart("cart_1", shopper, shopper)
      const container = buildContainer(cart.service)

      await run(container, [
        {
          id: "cart_1",
          shipping_address: { ...shopper, city: "Canelones" },
          billing_address: { ...shopper, city: "Maldonado" },
        },
      ])

      const saved = cart.carts.get("cart_1")!
      expect(saved.shipping_address_id).toBe(seeded.shipping_address!.id)
      expect(saved.billing_address_id).toBe(seeded.billing_address!.id)
      expect(cart.addresses.get(saved.shipping_address_id!)!.city).toBe(
        "Canelones"
      )
      expect(cart.addresses.get(saved.billing_address_id!)!.city).toBe(
        "Maldonado"
      )
      expect(cart.addresses.size).toBe(2)
    })

    it("replaces the whole address: fields left out are cleared, as a new row would have them", async () => {
      const cart = fakeCartModule()
      cart.seedCart("cart_1", { ...shopper, company: "Taller Sur" })
      const container = buildContainer(cart.service)

      // A region change resets the address to a country-only stub
      await run(container, [
        { id: "cart_1", shipping_address: { country_code: "uy" } },
      ])

      const saved = cart.carts.get("cart_1")!
      expect(cart.addresses.get(saved.shipping_address_id!)).toEqual(
        expect.objectContaining({
          country_code: "uy",
          first_name: null,
          last_name: null,
          phone: null,
          company: null,
          address_1: null,
          city: null,
          postal_code: null,
        })
      )
      expect(cart.addresses.size).toBe(1)
    })

    it("creates a row when the cart has none for that field", async () => {
      const cart = fakeCartModule()
      cart.seedCart("cart_1", { country_code: "uy" })
      const container = buildContainer(cart.service)

      await run(container, [{ id: "cart_1", billing_address: shopper }])

      const saved = cart.carts.get("cart_1")!
      expect(saved.billing_address_id).toBeTruthy()
      expect(saved.billing_address_id).not.toBe(saved.shipping_address_id)
      expect(cart.addresses.size).toBe(2)
    })

    it("does not move one row under both fields when they used to share it", async () => {
      const cart = fakeCartModule()
      cart.seedCart("cart_1", shopper)
      const shared = cart.carts.get("cart_1")!.shipping_address_id!
      cart.carts.get("cart_1")!.billing_address_id = shared
      const container = buildContainer(cart.service)

      await run(container, [
        { id: "cart_1", shipping_address: { ...shopper, city: "Salto" } },
      ])

      const saved = cart.carts.get("cart_1")!
      expect(saved.billing_address_id).toBe(shared)
      expect(cart.addresses.get(shared)!.city).toBe("Montevideo")
      expect(cart.addresses.get(saved.shipping_address_id!)!.city).toBe("Salto")
      expect(cart.orphans()).toEqual([])
    })
  })

  describe("an address set to null", () => {
    it("deletes the old row", async () => {
      const cart = fakeCartModule()
      const seeded = cart.seedCart("cart_1", shopper, shopper)
      const container = buildContainer(cart.service)

      await run(container, [{ id: "cart_1", shipping_address: null }])

      const saved = cart.carts.get("cart_1")!
      expect(saved.shipping_address_id).toBeNull()
      expect(cart.addresses.has(seeded.shipping_address!.id)).toBe(false)
      expect(cart.addresses.has(seeded.billing_address!.id)).toBe(true)
      expect(cart.orphans()).toEqual([])
    })
  })

  describe("an address with an id", () => {
    it("updates the cart's own row when the id is its own", async () => {
      const cart = fakeCartModule()
      const seeded = cart.seedCart("cart_1", shopper)
      const container = buildContainer(cart.service)

      await run(container, [
        {
          id: "cart_1",
          shipping_address: {
            id: seeded.shipping_address!.id,
            city: "Paysandú",
          },
        },
      ])

      const row = cart.addresses.get(seeded.shipping_address!.id)!
      expect(row.city).toBe("Paysandú")
      // An update by id only touches the fields sent
      expect(row.first_name).toBe("Ana")
      expect(cart.addresses.size).toBe(1)
    })

    it.each([
      ["another cart's shipping address", "other-shipping"],
      ["another cart's billing address", "other-billing"],
      ["the cart's own billing address", "own-billing"],
      ["an address that doesn't exist", "missing"],
    ])("refuses %s and writes nothing", async (_label, which) => {
      const cart = fakeCartModule()
      const mine = cart.seedCart("cart_1", shopper, shopper)
      const theirs = cart.seedCart(
        "cart_2",
        { ...shopper, first_name: "Luis", phone: "098000000" },
        { ...shopper, first_name: "Luis", phone: "098000000" }
      )
      const container = buildContainer(cart.service)
      const before = JSON.parse(JSON.stringify([...cart.addresses]))

      const id = {
        "other-shipping": theirs.shipping_address!.id,
        "other-billing": theirs.billing_address!.id,
        "own-billing": mine.billing_address!.id,
        missing: "caaddr_missing",
      }[which]

      expect(
        await runRefused(container, [
          {
            id: "cart_1",
            shipping_address: { id, first_name: "Mallory", city: "X" },
          },
        ])
      ).toEqual([`Address ${id} is not this cart's shipping address`])

      expect(JSON.parse(JSON.stringify([...cart.addresses]))).toEqual(before)
      expect(cart.carts.get("cart_1")!.shipping_address_id).toBe(
        mine.shipping_address!.id
      )
      expect(cart.service.updateAddresses).not.toHaveBeenCalled()
      expect(cart.service.updateCarts).not.toHaveBeenCalled()
    })

    it("refuses an id when the cart has no address for that field", async () => {
      const cart = fakeCartModule()
      cart.seedCart("cart_1", shopper)
      const theirs = cart.seedCart("cart_2", shopper, shopper)
      const container = buildContainer(cart.service)

      expect(
        await runRefused(container, [
          {
            id: "cart_1",
            billing_address: { id: theirs.billing_address!.id },
          },
        ])
      ).toEqual([
        `Address ${
          theirs.billing_address!.id
        } is not this cart's billing address`,
      ])

      expect(cart.carts.get("cart_1")!.billing_address_id).toBeNull()
    })
  })

  describe("compensation", () => {
    it("restores a row updated in place, cleared fields included", async () => {
      const cart = fakeCartModule()
      const seeded = cart.seedCart("cart_1", { ...shopper, company: "Taller" })
      const container = buildContainer(cart.service)
      const before = { ...cart.addresses.get(seeded.shipping_address!.id)! }

      const errors = await runAndFail(container, [
        { id: "cart_1", shipping_address: { country_code: "uy" } },
      ])

      expect(errors).toHaveLength(1)
      expect(cart.carts.get("cart_1")!.shipping_address_id).toBe(before.id)
      expect(cart.addresses.get(before.id)).toEqual(
        expect.objectContaining(before)
      )
      expect(cart.addresses.size).toBe(1)
    })

    it("removes a row it created and clears the pointer", async () => {
      const cart = fakeCartModule()
      cart.seedCart("cart_1", shopper)
      const container = buildContainer(cart.service)

      await runAndFail(container, [{ id: "cart_1", billing_address: shopper }])

      expect(cart.carts.get("cart_1")!.billing_address_id).toBeNull()
      expect(cart.addresses.size).toBe(1)
      expect(cart.orphans()).toEqual([])
    })

    it("undoes both fields of one cart in a single cart update", async () => {
      const cart = fakeCartModule()
      cart.seedCart("cart_1", null, null)
      const kept = cart.seedCart("cart_2", shopper, shopper)
      const container = buildContainer(cart.service)

      await runAndFail(container, [
        { id: "cart_1", shipping_address: shopper, billing_address: shopper },
        { id: "cart_2", shipping_address: null, billing_address: null },
      ])

      expect(cart.carts.get("cart_1")).toEqual(
        expect.objectContaining({
          shipping_address_id: null,
          billing_address_id: null,
        })
      )
      expect(cart.carts.get("cart_2")).toEqual(
        expect.objectContaining({
          shipping_address_id: kept.shipping_address!.id,
          billing_address_id: kept.billing_address!.id,
        })
      )
      expect(cart.addresses.size).toBe(2)
      expect(cart.orphans()).toEqual([])
      const compensationUpdates = cart.service.updateCarts.mock.calls.slice(1)
      expect(compensationUpdates).toHaveLength(1)
      expect(compensationUpdates[0][0].map((d) => d.id)).toEqual([
        "cart_1",
        "cart_2",
      ])
    })

    it("brings back a row it deleted, under the same id", async () => {
      const cart = fakeCartModule()
      const seeded = cart.seedCart("cart_1", shopper)
      const container = buildContainer(cart.service)
      const before = { ...cart.addresses.get(seeded.shipping_address!.id)! }

      await runAndFail(container, [{ id: "cart_1", shipping_address: null }])

      expect(cart.carts.get("cart_1")!.shipping_address_id).toBe(before.id)
      expect(cart.addresses.get(before.id)).toEqual(
        expect.objectContaining(before)
      )
    })

    const seedShared = () => {
      const cart = fakeCartModule()
      cart.seedCart("cart_1", shopper)
      const shared = cart.carts.get("cart_1")!.shipping_address_id!
      cart.carts.get("cart_1")!.billing_address_id = shared
      return { cart, shared }
    }

    it("points a field back at the row it shared when it got a new one", async () => {
      const { cart, shared } = seedShared()
      const container = buildContainer(cart.service)

      await runAndFail(container, [
        { id: "cart_1", shipping_address: { ...shopper, city: "Salto" } },
      ])

      expect(cart.carts.get("cart_1")).toEqual(
        expect.objectContaining({
          shipping_address_id: shared,
          billing_address_id: shared,
        })
      )
      expect(cart.addresses.size).toBe(1)
    })

    it("points a field back at the row it shared when it was cleared", async () => {
      const { cart, shared } = seedShared()
      const container = buildContainer(cart.service)

      await runAndFail(container, [{ id: "cart_1", shipping_address: null }])

      expect(cart.carts.get("cart_1")).toEqual(
        expect.objectContaining({
          shipping_address_id: shared,
          billing_address_id: shared,
        })
      )
      expect(cart.addresses.size).toBe(1)
    })
  })

  describe("a write inside the step failing", () => {
    it("restores a row it already updated in place before rethrowing", async () => {
      const cart = fakeCartModule()
      const seeded = cart.seedCart("cart_1", shopper)
      const before = { ...cart.addresses.get(seeded.shipping_address!.id)! }
      cart.service.updateCarts.mockImplementationOnce(async () => {
        throw new Error("cart update failed")
      })
      const container = buildContainer(cart.service)

      const errors = await runRefused(container, [
        { id: "cart_1", shipping_address: { country_code: "uy" } },
      ])

      expect(errors).toEqual(["cart update failed"])
      expect(cart.addresses.get(before.id)).toEqual(
        expect.objectContaining(before)
      )
    })

    it("rethrows the original error when restoring the rows fails too, and warns without personal data", async () => {
      const cart = fakeCartModule()
      const seeded = cart.seedCart("cart_1", shopper)
      const updateAddresses = cart.service.updateAddresses
      updateAddresses.mockImplementationOnce(
        updateAddresses.getMockImplementation()!
      )
      updateAddresses.mockImplementationOnce(async () => {
        throw new Error("restore failed")
      })
      cart.service.updateCarts.mockImplementationOnce(async () => {
        throw new Error("cart update failed")
      })
      const logger = { warn: jest.fn() }
      const container = buildContainer(cart.service, logger)

      const errors = await runRefused(container, [
        { id: "cart_1", shipping_address: { country_code: "uy" } },
      ])

      expect(errors).toEqual(["cart update failed"])
      expect(logger.warn).toHaveBeenCalledTimes(1)
      const [message] = logger.warn.mock.calls[0]
      expect(message).toContain("cart_1")
      expect(message).toContain(seeded.shipping_address!.id)
      for (const value of Object.values(shopper)) {
        expect(message).not.toContain(value)
      }
    })

    it("links a deleted row again when the cart update fails after the delete", async () => {
      const cart = fakeCartModule()
      const seeded = cart.seedCart("cart_1", shopper)
      const before = { ...cart.addresses.get(seeded.shipping_address!.id)! }
      cart.service.updateCarts.mockImplementationOnce(async () => {
        throw new Error("cart update failed")
      })
      const container = buildContainer(cart.service)

      const errors = await runRefused(container, [
        { id: "cart_1", shipping_address: null },
      ])

      expect(errors).toEqual(["cart update failed"])
      expect(cart.carts.get("cart_1")!.shipping_address_id).toBe(before.id)
      expect(cart.addresses.get(before.id)).toEqual(
        expect.objectContaining(before)
      )
    })

    it("leaves the cart and its pointers as they were when the delete fails", async () => {
      const cart = fakeCartModule()
      const seeded = cart.seedCart("cart_1", { ...shopper, company: "Taller" })
      const before = { ...cart.addresses.get(seeded.shipping_address!.id)! }
      cart.service.deleteAddresses.mockImplementationOnce(async () => {
        throw new Error("delete failed")
      })
      const container = buildContainer(cart.service)

      const errors = await runRefused(container, [
        {
          id: "cart_1",
          region_id: "reg_2",
          shipping_address: null,
          billing_address: shopper,
        },
      ])

      expect(errors).toEqual(["delete failed"])
      expect(cart.service.updateCarts).not.toHaveBeenCalled()
      expect(cart.carts.get("cart_1")).toEqual(
        expect.objectContaining({
          region_id: "reg_1",
          shipping_address_id: before.id,
          billing_address_id: null,
        })
      )
      expect(cart.addresses.get(before.id)).toEqual(
        expect.objectContaining(before)
      )
      expect(cart.addresses.size).toBe(1)
    })
  })

  describe("review of #121", () => {
    it("treats an empty id as no id", async () => {
      const cart = fakeCartModule()
      const seeded = cart.seedCart("cart_1", shopper)
      const container = buildContainer(cart.service)

      expect(
        await runRefused(container, [
          { id: "cart_1", shipping_address: { id: "", city: "Salto" } },
        ])
      ).toEqual([])

      expect(cart.carts.get("cart_1")!.shipping_address_id).toBe(
        seeded.shipping_address!.id
      )
      expect(cart.addresses.get(seeded.shipping_address!.id)).toEqual(
        expect.objectContaining({ city: "Salto", first_name: null })
      )
      expect(cart.addresses.size).toBe(1)
    })

    it("undoes an inserted row by the id the cart update returned, without reading the cart again", async () => {
      const cart = fakeCartModule()
      cart.seedCart("cart_1", shopper)
      const container = buildContainer(cart.service)

      await runAndFail(container, [{ id: "cart_1", billing_address: shopper }])

      expect(cart.carts.get("cart_1")!.billing_address_id).toBeNull()
      expect(cart.addresses.size).toBe(1)
      // The step's two reads; none at undo time
      expect(cart.service.listCarts).toHaveBeenCalledTimes(2)
    })
  })
})
