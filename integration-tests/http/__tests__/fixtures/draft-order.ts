import { ProductStatus } from "@medusajs/utils"
import { adminHeaders } from "../../../helpers/create-admin-user"

/** A US store that sells one product and ships it two ways. */
export async function createDraftOrderStore({
  api,
  price,
  shipping,
  automatic_taxes = false,
}: {
  api: any
  price: number
  shipping: { standard: number; express: number }
  automatic_taxes?: boolean
}) {
  const post = async (path: string, body: object = {}) =>
    (await api.post(`/admin/${path}`, body, adminHeaders)).data

  const regionId = (
    await post("regions", {
      name: "US",
      currency_code: "usd",
      countries: ["us"],
      automatic_taxes,
    })
  ).region.id as string
  const salesChannelId = (await post("sales-channels", { name: "Web" }))
    .sales_channel.id as string
  const location = (await post("stock-locations", { name: "Depot" }))
    .stock_location.id
  const profile = (
    await post("shipping-profiles", { name: "Default", type: "default" })
  ).shipping_profile.id
  const [{ id: setId }] = (
    await post(
      `stock-locations/${location}/fulfillment-sets?fields=*fulfillment_sets`,
      { name: "Deliveries", type: "shipping" }
    )
  ).stock_location.fulfillment_sets
  const [{ id: zoneId }] = (
    await post(`fulfillment-sets/${setId}/service-zones`, {
      name: "US",
      geo_zones: [{ type: "country", country_code: "us" }],
    })
  ).fulfillment_set.service_zones
  await post(`stock-locations/${location}/fulfillment-providers`, {
    add: ["manual_test-provider"],
  })
  await post(`stock-locations/${location}/sales-channels`, {
    add: [salesChannelId],
  })
  const option = async (name: string, amount: number) =>
    (
      await post("shipping-options", {
        name,
        service_zone_id: zoneId,
        shipping_profile_id: profile,
        provider_id: "manual_test-provider",
        price_type: "flat",
        type: { label: name, description: name, code: name },
        prices: [{ currency_code: "usd", amount }],
        rules: [],
      })
    ).shipping_option.id as string
  const standardId = await option("standard", shipping.standard)
  const expressId = await option("express", shipping.express)
  const variantId = (
    await post("products", {
      title: "Tee",
      status: ProductStatus.PUBLISHED,
      shipping_profile_id: profile,
      options: [{ title: "Size", values: ["S"] }],
      sales_channels: [{ id: salesChannelId }],
      variants: [
        {
          title: "S",
          options: { Size: "S" },
          manage_inventory: false,
          prices: [{ currency_code: "usd", amount: price }],
        },
      ],
    })
  ).product.variants[0].id as string

  return { regionId, salesChannelId, standardId, expressId, variantId }
}
