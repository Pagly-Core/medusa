import type {
  BigNumberInput,
  ReservationItemDTO,
} from "@medusajs/framework/types"
import { MathBN } from "@medusajs/framework/utils"

type Reservation = Pick<
  ReservationItemDTO,
  "inventory_item_id" | "location_id" | "quantity"
> & { raw_quantity?: BigNumberInput }

/** The units reserved, added up by whatever `keyOf` says. */
const sumBy = (
  reservations: Reservation[],
  keyOf: (reservation: Reservation) => string
) => {
  const units = new Map<string, BigNumberInput>()
  for (const reservation of reservations) {
    const key = keyOf(reservation)
    units.set(
      key,
      MathBN.add(
        units.get(key) ?? 0,
        reservation.raw_quantity ?? reservation.quantity
      )
    )
  }
  return units
}

/**
 * Pagly: whether a line's reservations hold the given quantity of its variant:
 * `exactly` that, `enough` for it, or neither.
 */
export const holdsReservations = (
  reservations: Reservation[],
  variant: any,
  quantity: BigNumberInput
): "exactly" | "enough" | undefined => {
  const pieces: any[] = variant?.inventory_items ?? []
  if (!variant?.manage_inventory || !reservations.length || !pieces.length) {
    return
  }

  const held = sumBy(reservations, (r) => r.inventory_item_id)
  const compare = (is: (a: BigNumberInput, b: BigNumberInput) => boolean) =>
    pieces.every(({ inventory_item_id, required_quantity }) =>
      is(
        held.get(inventory_item_id) ?? 0,
        MathBN.mult(required_quantity, quantity)
      )
    )

  if (held.size === pieces.length && compare(MathBN.eq)) {
    return "exactly"
  }

  return compare(MathBN.gte) ? "enough" : undefined
}

/**
 * Pagly: what each reservation of a line is left with when they hold `enough`
 * for the given quantity of its variant, and what that frees. None when a piece
 * has several, or one isn't of the variant anymore: those are made again.
 */
export const lowerReservations = (
  reservations: (Reservation & { id: string })[],
  variant: any,
  quantity: BigNumberInput
) => {
  const pieces: any[] = variant.inventory_items
  const lowered = pieces.flatMap(({ inventory_item_id, required_quantity }) => {
    const held = reservations.filter(
      (r) => r.inventory_item_id === inventory_item_id
    )
    if (held.length !== 1) {
      return []
    }

    const [reservation] = held
    const left = MathBN.mult(required_quantity, quantity)
    const freed: Reservation = {
      ...reservation,
      raw_quantity: MathBN.sub(
        reservation.raw_quantity ?? reservation.quantity,
        left
      ),
    }
    return { id: reservation.id, quantity: left, freed }
  })

  return lowered.length === pieces.length &&
    lowered.length === reservations.length
    ? lowered
    : undefined
}

/**
 * Pagly: the variants as they will be once the given reservations are deleted,
 * with what those hold available again in the stock levels.
 */
export const freeReservedStock = (
  variants: any[],
  reservations: Reservation[]
): any[] => {
  const freed = sumBy(
    reservations,
    (r) => `${r.location_id}:${r.inventory_item_id}`
  )

  return variants.map(
    (variant) =>
      variant && {
        ...variant,
        inventory_items: variant.inventory_items?.map((item) => ({
          ...item,
          inventory: item.inventory && {
            ...item.inventory,
            location_levels: item.inventory.location_levels?.map((level) => ({
              ...level,
              raw_reserved_quantity: MathBN.sub(
                level.raw_reserved_quantity ?? level.reserved_quantity ?? 0,
                freed.get(`${level.location_id}:${item.inventory_item_id}`) ?? 0
              ),
            })),
          },
        })),
      }
  )
}
