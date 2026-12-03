import { pickupStockLocationId } from "../pickup-stock-location"

const SHOWROOM = "sloc_showroom"
const DEPOSITO = "sloc_deposito"
const TIENDA = "sloc_tienda"

const line = (id: string, quantity = 1, requiredQuantity = 1) => ({
  id,
  quantity,
  variant: {
    inventory_items: [
      { required_quantity: requiredQuantity, inventory: { id: `iitem_${id}` } },
    ],
  },
})

const reservedAt = (lineId: string, locationId: string) => ({
  line_item_id: lineId,
  inventory_item_id: `iitem_${lineId}`,
  location_id: locationId,
})

const levelAtShowroom = (lineId: string, stocked: number, reserved = 0) => ({
  inventory_item_id: `iitem_${lineId}`,
  location_id: SHOWROOM,
  stocked_quantity: stocked,
  reserved_quantity: reserved,
})

describe("pickupStockLocationId (decision 2026-12-03, N-67)", () => {
  it("keeps the given location for anything but a pickup", () => {
    expect(
      pickupStockLocationId({
        requestedLocationId: SHOWROOM,
        isPickup: false,
        items: [line("cushion")],
        quantities: {},
        reservations: [reservedAt("cushion", DEPOSITO)],
        levels: [],
      })
    ).toEqual(SHOWROOM)
  })

  it("fulfils from the Depósito where the order is reserved when the Showroom has no level", () => {
    expect(
      pickupStockLocationId({
        requestedLocationId: SHOWROOM,
        isPickup: true,
        items: [line("cushion")],
        quantities: {},
        reservations: [reservedAt("cushion", DEPOSITO)],
        levels: [],
      })
    ).toEqual(DEPOSITO)
  })

  it("fulfils from the Depósito when what the Showroom has left is too little for the kits", () => {
    expect(
      pickupStockLocationId({
        requestedLocationId: SHOWROOM,
        isPickup: true,
        // 2 kits of 3: 6 units; the Showroom has 7 with 2 reserved.
        items: [line("kit", 2, 3)],
        quantities: { kit: 2 },
        reservations: [reservedAt("kit", DEPOSITO)],
        levels: [levelAtShowroom("kit", 7, 2)],
      })
    ).toEqual(DEPOSITO)
  })

  it("keeps the Showroom when it holds the stock, as upstream moves the reservation there", () => {
    expect(
      pickupStockLocationId({
        requestedLocationId: SHOWROOM,
        isPickup: true,
        items: [line("cushion", 2)],
        quantities: { cushion: 1 },
        reservations: [reservedAt("cushion", DEPOSITO)],
        levels: [levelAtShowroom("cushion", 1)],
      })
    ).toEqual(SHOWROOM)
  })

  it("keeps the Showroom when the items are reserved there", () => {
    expect(
      pickupStockLocationId({
        requestedLocationId: SHOWROOM,
        isPickup: true,
        items: [line("cushion")],
        quantities: {},
        reservations: [reservedAt("cushion", SHOWROOM)],
        levels: [],
      })
    ).toEqual(SHOWROOM)
  })

  it("refuses items reserved at several locations the Showroom can't cover", () => {
    const run = (reservations: ReturnType<typeof reservedAt>[]) => () =>
      pickupStockLocationId({
        requestedLocationId: SHOWROOM,
        isPickup: true,
        items: [line("cushion"), line("throw")],
        quantities: {},
        reservations,
        levels: [],
      })

    expect(
      run([reservedAt("cushion", DEPOSITO), reservedAt("throw", TIENDA)])
    ).toThrow("fulfill the items reserved at each location separately")
    expect(
      run([reservedAt("cushion", DEPOSITO), reservedAt("throw", SHOWROOM)])
    ).toThrow("fulfill the items reserved at each location separately")
  })
})
