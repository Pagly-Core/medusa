import {
  CartAddressDTO,
  ICartModuleService,
  UpdateAddressDTO,
  UpdateCartDTO,
  UpdateCartWorkflowInputDTO,
} from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
  getSelectsAndRelationsFromObjectArray,
} from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { metadataToRestore } from "../../common/utils/metadata-to-restore"

/**
 * The details of the carts to update.
 */
export type UpdateCartsStepInput = UpdateCartWorkflowInputDTO[]

const ADDRESS_FIELDS = ["shipping_address", "billing_address"] as const
type AddressField = (typeof ADDRESS_FIELDS)[number]

/**
 * The columns a new address row starts with as null. An address saved without
 * an id replaces the cart's address, so the columns it leaves out are cleared,
 * as they were when it was inserted as a new row.
 */
const ADDRESS_COLUMNS = [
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
] as const

type AddressRef = { cart_id: string; field: AddressField }
/** A field moved off a row it shared with the cart's other field. */
type UnsharedAddress = AddressRef & { shared_id: string }
type DeletedAddress = AddressRef & { address: CartAddressDTO }
/** A row the cart module inserted, with the row it left if it was shared. */
type CreatedAddress = AddressRef & { shared_id?: string; created_id?: string }

type AddressRow = Omit<CartAddressDTO, "created_at" | "updated_at">

const withoutTimestamps = (
  address: CartAddressDTO & { deleted_at?: Date | string | null }
): AddressRow => {
  const { created_at, updated_at, deleted_at, ...row } = address
  return row
}

const fieldLabel = (field: AddressField) => field.replace("_", " ")

/** Writes address rows back to a snapshot, cleared columns included. */
const restoreAddressRows = async (
  cartModule: ICartModuleService,
  rows: CartAddressDTO[]
) => {
  if (!rows.length) {
    return
  }
  await cartModule.updateAddresses(
    rows.map(
      (address) =>
        ({
          ...withoutTimestamps(address),
          // Pagly: null, not undefined, so metadata a replace wrote is cleared
          metadata: address.metadata ?? null,
        } as UpdateAddressDTO)
    )
  )
}

/**
 * Cart updates that link deleted rows again under their own ids, one per
 * cart. Given a row it doesn't hold, the cart module inserts it and links it.
 */
const relinkDeletedRows = (deleted: DeletedAddress[]): UpdateCartDTO[] => {
  const byCart = new Map<string, UpdateCartDTO>()
  for (const { cart_id, field, address } of deleted) {
    byCart.set(cart_id, {
      ...byCart.get(cart_id),
      id: cart_id,
      [field]: withoutTimestamps(address) as UpdateAddressDTO,
    })
  }
  return [...byCart.values()]
}

/**
 * Turns the address fields of each cart update into writes on the cart's own
 * rows. It reads every cart's current addresses itself and never trusts an id
 * sent by the client: an id must be the cart's own address for that field.
 * Every check runs before anything is written.
 */
const planAddressWrites = async (
  cartModule: ICartModuleService,
  data: UpdateCartsStepInput
) => {
  const addressesToUpdate: UpdateAddressDTO[] = []
  const addressesBeforeUpdate: CartAddressDTO[] = []
  const addressesCreated: CreatedAddress[] = []
  const addressesToDelete: DeletedAddress[] = []
  const addressesUnlinked: UnsharedAddress[] = []

  const touched = data.filter((cart) =>
    ADDRESS_FIELDS.some((field) => cart[field] !== undefined)
  )
  if (!touched.length) {
    return {
      cartsToUpdate: data,
      addressesToUpdate,
      addressesBeforeUpdate,
      addressesCreated,
      addressesToDelete,
      addressesUnlinked,
    }
  }

  const current = await cartModule.listCarts(
    { id: touched.map((cart) => cart.id) },
    {
      select: ["id", "shipping_address_id", "billing_address_id"],
      relations: ["shipping_address", "billing_address"],
    }
  )
  const currentById = new Map(current.map((cart) => [cart.id, cart]))

  const cartsToUpdate = data.map((input) => {
    if (!touched.includes(input)) {
      return input
    }

    const cart = currentById.get(input.id)
    const next: UpdateCartWorkflowInputDTO = { ...input }

    for (const field of ADDRESS_FIELDS) {
      const incoming = input[field]
      if (incoming === undefined) {
        continue
      }

      const own = cart?.[field] ?? null
      const otherField: AddressField =
        field === "shipping_address" ? "billing_address" : "shipping_address"
      // A row both fields point at can't be rewritten for one of them only
      const shared = !!own && cart?.[otherField]?.id === own.id

      if (incoming === null) {
        if (own && !shared) {
          addressesToDelete.push({ cart_id: input.id, field, address: own })
        } else if (own) {
          addressesUnlinked.push({
            cart_id: input.id,
            field,
            shared_id: own.id,
          })
        }
        continue
      }

      // An empty id counts as no id, as upstream
      const incomingId = "id" in incoming ? incoming.id : undefined
      if (incomingId) {
        if (!own || incomingId !== own.id) {
          throw new MedusaError(
            MedusaError.Types.NOT_ALLOWED,
            `Address ${incomingId} is not this cart's ${fieldLabel(field)}`
          )
        }
        addressesBeforeUpdate.push(own)
        addressesToUpdate.push({ ...incoming, id: own.id } as UpdateAddressDTO)
        delete next[field]
        continue
      }

      if (own && !shared) {
        const cleared = Object.fromEntries(
          ADDRESS_COLUMNS.map((column) => [column, null])
        )
        addressesBeforeUpdate.push(own)
        addressesToUpdate.push({
          ...cleared,
          ...incoming,
          id: own.id,
        } as UpdateAddressDTO)
        delete next[field]
        continue
      }

      // No row of its own yet: the cart module inserts one. A copy, so one
      // object sent for both fields never ends up as one row.
      next[field] = { ...incoming }
      addressesCreated.push({
        cart_id: input.id,
        field,
        ...(own ? { shared_id: own.id } : {}),
      })
    }

    return next
  })

  return {
    cartsToUpdate,
    addressesToUpdate,
    addressesBeforeUpdate,
    addressesCreated,
    addressesToDelete,
    addressesUnlinked,
  }
}

export const updateCartsStepId = "update-carts"
/**
 * This step updates a cart.
 *
 * @example
 * const data = updateCartsStep([{
 *   id: "cart_123",
 *   email: "customer@gmail.com",
 * }])
 */
export const updateCartsStep = createStep(
  updateCartsStepId,
  async (data: UpdateCartsStepInput, { container }) => {
    const cartModule = container.resolve<ICartModuleService>(Modules.CART)

    if (!data.length) {
      return new StepResponse([], {
        cartsBeforeUpdate: [],
        metadataWritten: {} as Record<string, string[]>,
        addressesBeforeUpdate: [],
        addressesCreated: [],
        addressesDeleted: [],
        addressesUnlinked: [],
      })
    }

    const { selects, relations } = getSelectsAndRelationsFromObjectArray(data, {
      requiredFields: [
        "id",
        "region_id",
        "customer_id",
        "sales_channel_id",
        "email",
        "currency_code",
        "metadata",
        "completed_at",
      ],
    })
    const cartsBeforeUpdate = await cartModule.listCarts(
      { id: data.map((d) => d.id) },
      { select: selects, relations }
    )

    // Pagly: a cart keeps one row per address field. An address without an
    // id updates the cart's current row in place instead of inserting a new
    // one (the old row, with the shopper's personal data, was left behind),
    // an id that isn't the cart's own for that field is refused, and an
    // address set to null deletes its row.
    const plan = await planAddressWrites(cartModule, data)

    if (plan.addressesToUpdate.length) {
      await cartModule.updateAddresses(plan.addressesToUpdate)
    }

    // The rows to delete go first (the cart's pointer is ON DELETE SET NULL),
    // so the cart update is the last write and nothing after it can fail.
    let deleted = false
    let updatedCart: Awaited<ReturnType<ICartModuleService["updateCarts"]>>
    try {
      if (plan.addressesToDelete.length) {
        await cartModule.deleteAddresses(
          plan.addressesToDelete.map(({ address }) => address.id)
        )
        deleted = true
      }

      updatedCart = await cartModule.updateCarts(plan.cartsToUpdate)
    } catch (error) {
      // A failed step gets no compensation: put back what was already
      // written, and fail with the original error even if that fails too.
      try {
        await restoreAddressRows(cartModule, plan.addressesBeforeUpdate)
        if (deleted) {
          await cartModule.updateCarts(
            relinkDeletedRows(plan.addressesToDelete)
          )
        }
      } catch {
        // Ids only: the rows hold the shopper's personal data
        const rows = [
          ...plan.addressesBeforeUpdate.map(({ id }) => id),
          ...(deleted
            ? plan.addressesToDelete.map(({ address }) => address.id)
            : []),
        ]
        container
          .resolve(ContainerRegistrationKeys.LOGGER, {
            allowUnregistered: true,
          })
          ?.warn(
            `Cart update failed and its addresses couldn't be restored. Carts: ${data
              .map(({ id }) => id)
              .join(", ")}. Address rows: ${rows.join(", ")}`
          )
      }
      throw error
    }

    // The rows the cart module inserted, by the ids it returned
    const updatedById = new Map(
      updatedCart.map((cart) => [cart.id, cart] as const)
    )
    for (const created of plan.addressesCreated) {
      created.created_id = updatedById.get(created.cart_id)?.[created.field]?.id
    }

    return new StepResponse(updatedCart, {
      cartsBeforeUpdate,
      // Pagly: the undo puts back only the metadata keys each cart's update
      // wrote (see the undo).
      metadataWritten: Object.fromEntries<string[]>(
        data.map((update) => [update.id, Object.keys(update.metadata ?? {})])
      ),
      addressesBeforeUpdate: plan.addressesBeforeUpdate,
      addressesCreated: plan.addressesCreated,
      addressesDeleted: plan.addressesToDelete,
      addressesUnlinked: plan.addressesUnlinked,
    })
  },
  async (dataToCompensate, { container }) => {
    if (!dataToCompensate) {
      return
    }

    const {
      cartsBeforeUpdate,
      metadataWritten = {},
      addressesBeforeUpdate,
      addressesCreated = [],
      addressesDeleted = [],
      addressesUnlinked = [],
    } = dataToCompensate

    const cartModule = container.resolve<ICartModuleService>(Modules.CART)

    await restoreAddressRows(cartModule, addressesBeforeUpdate)

    // Pagly: undo the pointer changes too, in the same cart update below. A
    // row this step inserted for an empty field is unlinked and deleted, and
    // a row it deleted comes back under its own id: the cart module inserts
    // an address with an id it doesn't hold, and links it. A field that left
    // a row shared with the other field points at that row again.
    const pointers = new Map<
      string,
      Partial<Record<AddressField, UpdateAddressDTO | null>>
    >()
    const pointTo = (
      cartId: string,
      field: AddressField,
      value: UpdateAddressDTO | null
    ) => pointers.set(cartId, { ...pointers.get(cartId), [field]: value })

    const createdIds: string[] = []
    for (const { cart_id, field, shared_id, created_id } of addressesCreated) {
      if (created_id) {
        createdIds.push(created_id)
        pointTo(cart_id, field, shared_id ? { id: shared_id } : null)
      }
    }

    for (const { cart_id, field, shared_id } of addressesUnlinked) {
      pointTo(cart_id, field, { id: shared_id })
    }

    for (const update of relinkDeletedRows(addressesDeleted)) {
      for (const field of ADDRESS_FIELDS) {
        const row = update[field]
        if (row) {
          pointTo(update.id, field, row as UpdateAddressDTO)
        }
      }
    }

    const dataToUpdate: UpdateCartDTO[] = []

    for (const cart of cartsBeforeUpdate) {
      dataToUpdate.push({
        id: cart.id,
        region_id: cart.region_id,
        customer_id: cart.customer_id,
        sales_channel_id: cart.sales_channel_id,
        email: cart.email,
        currency_code: cart.currency_code,
        // Pagly: only the keys this update wrote. Another step's key written
        // after it (the storefront plugin's charge mark, from
        // completeCartWorkflow's beforeCharge hook) outlives a later failure;
        // restoring the snapshot would wipe it.
        ...(metadataWritten[cart.id]?.length
          ? {
              metadata: metadataToRestore(
                cart.metadata,
                metadataWritten[cart.id]
              ),
            }
          : {}),
        completed_at: cart.completed_at,
        ...pointers.get(cart.id),
      })
    }

    const restored = await cartModule.updateCarts(dataToUpdate)

    if (createdIds.length) {
      await cartModule.deleteAddresses(createdIds)
    }

    return restored
  }
)
