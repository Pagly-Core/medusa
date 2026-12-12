import { HttpTypes } from "@medusajs/types"

/** Pagly: the store the Tienda page specs read, as the Figma frame shows it. */
export const makeStore = (
  overrides: Partial<HttpTypes.AdminStore> = {}
): HttpTypes.AdminStore =>
  ({
    id: "store_1",
    name: "Salvajes",
    default_region_id: "reg_uy",
    default_sales_channel_id: "sc_1",
    default_location_id: "sloc_1",
    supported_currencies: [
      {
        id: "stocur_uyu",
        currency_code: "uyu",
        is_default: true,
        currency: { code: "uyu", name: "Uruguayan Peso" },
      },
      {
        id: "stocur_usd",
        currency_code: "usd",
        is_default: false,
        currency: { code: "usd", name: "US Dollar" },
      },
    ],
    supported_locales: [],
    metadata: { theme: "salvajes" },
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  }) as unknown as HttpTypes.AdminStore
