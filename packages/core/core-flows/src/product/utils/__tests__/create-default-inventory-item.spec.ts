import * as defaultInventoryItem from "../create-default-inventory-item"

const { createDefaultInventoryItem } = defaultInventoryItem

describe("createDefaultInventoryItem", () => {
  it("names the item after the product when the variant is the default one", () => {
    const item = createDefaultInventoryItem(
      { title: "Default variant", sku: "TAZA-01" },
      "Taza de cerámica"
    )

    expect(item.title).toEqual("Taza de cerámica")
    expect(item.description).toEqual("Taza de cerámica")
  })

  it.each(["Default variant", "default variant", "Default", "  DEFAULT  "])(
    "treats %p as the default variant",
    (variantTitle) => {
      const item = createDefaultInventoryItem(
        { title: variantTitle },
        "Taza de cerámica"
      )

      expect(item.title).toEqual("Taza de cerámica")
      expect(item.description).toEqual("Taza de cerámica")
    }
  )

  it("names the item after the product when the variant has no title", () => {
    expect(createDefaultInventoryItem({}, "Taza de cerámica").title).toEqual(
      "Taza de cerámica"
    )
    expect(
      createDefaultInventoryItem({ title: null }, "Taza de cerámica").title
    ).toEqual("Taza de cerámica")
    expect(
      createDefaultInventoryItem({ title: "  " }, "Taza de cerámica").title
    ).toEqual("Taza de cerámica")
  })

  it("adds a named variant's title after the product's", () => {
    const item = createDefaultInventoryItem(
      { title: "S / Blanco" },
      "Remera básica"
    )

    expect(item.title).toEqual("Remera básica · S / Blanco")
    expect(item.description).toEqual("Remera básica · S / Blanco")
  })

  it("does not repeat a variant titled like its product", () => {
    const item = createDefaultInventoryItem(
      { title: "taza de cerámica" },
      "Taza de cerámica"
    )

    expect(item.title).toEqual("Taza de cerámica")
  })

  it("keeps the variant's title when the product's is not known", () => {
    expect(createDefaultInventoryItem({ title: "S / Blanco" }).title).toEqual(
      "S / Blanco"
    )
    expect(
      createDefaultInventoryItem({ title: "Default variant" }, null).title
    ).toEqual("Default variant")
    expect(
      createDefaultInventoryItem({ title: "Default variant" }, "  ").title
    ).toEqual("Default variant")
  })

  it("still carries the variant's other fields over", () => {
    const item = createDefaultInventoryItem(
      {
        title: "Default variant",
        sku: "TAZA-01",
        origin_country: "UY",
        mid_code: "mid",
        material: "Cerámica",
        weight: 350,
        length: 10,
        height: 9,
        width: 8,
        hs_code: "6912",
      },
      "Taza de cerámica"
    )

    expect(item).toEqual({
      sku: "TAZA-01",
      origin_country: "UY",
      mid_code: "mid",
      material: "Cerámica",
      weight: 350,
      length: 10,
      height: 9,
      width: 8,
      title: "Taza de cerámica",
      description: "Taza de cerámica",
      hs_code: "6912",
      requires_shipping: true,
    })
  })
})

describe("renameDefaultInventoryItems", () => {
  const rename = (
    before: Parameters<
      typeof defaultInventoryItem.renameDefaultInventoryItems
    >[0],
    after: Parameters<
      typeof defaultInventoryItem.renameDefaultInventoryItems
    >[1]
  ) => {
    expect(defaultInventoryItem.renameDefaultInventoryItems).toBeInstanceOf(
      Function
    )

    return defaultInventoryItem.renameDefaultInventoryItems(before, after)
  }

  const variant = (
    variantTitle: string,
    productTitle: string,
    item?: { title: string; description?: string }
  ) => ({
    id: "variant_1",
    title: variantTitle,
    product: { title: productTitle },
    inventory_items: item
      ? [
          {
            inventory: {
              id: "iitem_1",
              title: item.title,
              description: item.description ?? item.title,
            },
          },
        ]
      : [],
  })

  it("renames a one-version product's item when the product is renamed", () => {
    expect(
      rename(
        [variant("Default variant", "Taza blanca", { title: "Taza blanca" })],
        [variant("Default variant", "Taza de cerámica")]
      )
    ).toEqual([
      {
        id: "iitem_1",
        title: "Taza de cerámica",
        description: "Taza de cerámica",
      },
    ])
  })

  it("renames a named variant's item when its product is renamed", () => {
    expect(
      rename(
        [
          variant("S / Blanco", "Remera básica", {
            title: "Remera básica · S / Blanco",
          }),
        ],
        [variant("S / Blanco", "Remera de lino")]
      )
    ).toEqual([
      {
        id: "iitem_1",
        title: "Remera de lino · S / Blanco",
        description: "Remera de lino · S / Blanco",
      },
    ])
  })

  it("adds the variant's title once the default variant gets one of its own", () => {
    expect(
      rename(
        [
          variant("Default variant", "Remera básica", {
            title: "Remera básica",
          }),
        ],
        [variant("S", "Remera básica")]
      )
    ).toEqual([
      {
        id: "iitem_1",
        title: "Remera básica · S",
        description: "Remera básica · S",
      },
    ])
  })

  it("renames the item when a named variant is renamed", () => {
    expect(
      rename(
        [
          variant("S / Blanco", "Remera básica", {
            title: "Remera básica · S / Blanco",
          }),
        ],
        [variant("S / Crudo", "Remera básica")]
      )
    ).toEqual([
      {
        id: "iitem_1",
        title: "Remera básica · S / Crudo",
        description: "Remera básica · S / Crudo",
      },
    ])
  })

  it("leaves an item the merchant renamed", () => {
    expect(
      rename(
        [
          variant("Default variant", "Taza blanca", {
            title: "Taza (depósito)",
          }),
        ],
        [variant("Default variant", "Taza de cerámica")]
      )
    ).toEqual([])
  })

  it("keeps a description the merchant wrote", () => {
    expect(
      rename(
        [
          variant("Default variant", "Taza blanca", {
            title: "Taza blanca",
            description: "Hecha a mano en Colonia",
          }),
        ],
        [variant("Default variant", "Taza de cerámica")]
      )
    ).toEqual([{ id: "iitem_1", title: "Taza de cerámica" }])
  })

  it("changes nothing when neither name changed", () => {
    expect(
      rename(
        [variant("S / Blanco", "Remera", { title: "Remera · S / Blanco" })],
        [variant("S / Blanco", "Remera")]
      )
    ).toEqual([])
  })

  it("skips a variant that is gone after the update", () => {
    expect(
      rename(
        [variant("Default variant", "Taza blanca", { title: "Taza blanca" })],
        []
      )
    ).toEqual([])
  })

  it("skips a variant with no inventory item", () => {
    expect(
      rename(
        [variant("Default variant", "Taza blanca")],
        [variant("Default variant", "Taza de cerámica")]
      )
    ).toEqual([])
  })
})

describe("the SKU of a default inventory item when its variant's changes", () => {
  const { renameDefaultInventoryItems: follow } = defaultInventoryItem
  const variant = (sku: string | null, items?: (string | null)[]) => ({
    id: "variant_1",
    title: "Grande",
    sku,
    product: { title: "Geoda" },
    inventory_items: items?.map((itemSku, index) => ({
      inventory: {
        id: `iitem_${index + 1}`,
        title: "Geoda · Grande",
        sku: itemSku,
      },
    })),
  })

  it("is set when the variant gets its first one", () => {
    expect(follow([variant(null, [null])], [variant("GDA-G")])).toEqual([
      { id: "iitem_1", sku: "GDA-G" },
    ])
  })

  it("follows a changed one, and one taken away", () => {
    expect(follow([variant("GDA-G", ["GDA-G"])], [variant("GDA-XL")])).toEqual([
      { id: "iitem_1", sku: "GDA-XL" },
    ])
    expect(follow([variant("GDA-G", ["GDA-G"])], [variant(null)])).toEqual([
      { id: "iitem_1", sku: null },
    ])
  })

  it("leaves an item with a SKU of its own", () => {
    expect(
      follow([variant("GDA-G", ["DEPOSITO-7"])], [variant("GDA-XL")])
    ).toEqual([])
  })

  it("leaves the items of a variant made of several", () => {
    expect(follow([variant(null, [null, null])], [variant("KIT")])).toEqual([])
  })

  it("leaves the item when another one has that SKU", () => {
    expect(
      follow(
        [variant(null, [null])],
        [variant("GDA-G")],
        [{ id: "iitem_9", sku: "GDA-G" }]
      )
    ).toEqual([])
  })

  it("takes the one another item leaves in the same save, and not one it keeps", () => {
    const named = (id: string, sku: string, itemSku = sku) => ({
      ...variant(sku),
      id: `variant_${id}`,
      inventory_items: [{ inventory: { id: `iitem_${id}`, sku: itemSku } }],
    })
    const holders = [
      { id: "iitem_b", sku: "B" },
      { id: "iitem_c", sku: "C" },
    ]
    const after = [
      { ...variant("B"), id: "variant_a" },
      { ...variant("C"), id: "variant_b" },
    ]
    const before = [named("a", "A"), named("b", "B")]

    expect(follow(before, after, holders.slice(0, 1))).toEqual([
      { id: "iitem_a", sku: "B" },
      { id: "iitem_b", sku: "C" },
    ])
    // Something else has C, so the second keeps B and the first can't have it.
    expect(follow(before, after, holders)).toEqual([])
  })

  it("leaves an item other variants share", () => {
    const [pack] = [variant(null, [null])]
    const shared = {
      ...pack,
      inventory_items: [
        {
          inventory: {
            ...pack.inventory_items![0].inventory,
            variants: [{ id: "variant_1" }, { id: "variant_2" }],
          },
        },
      ],
    }

    expect(follow([shared], [variant("PACK-3")])).toEqual([])
  })

  it("leaves an item the same save took off the variant", () => {
    expect(
      follow(
        [variant("GDA-G", ["GDA-G"])],
        [{ ...variant("GDA-XL"), inventory_items: [] }]
      )
    ).toEqual([])
  })

  it("changes the name and the SKU at once", () => {
    expect(
      follow(
        [variant(null, [null])],
        [{ ...variant("GDA-XL", [null]), title: "Extra grande" }]
      )
    ).toEqual([{ id: "iitem_1", title: "Geoda · Extra grande", sku: "GDA-XL" }])
  })
})
