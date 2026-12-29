import { HttpTypes } from "@medusajs/types"
import { TFunction } from "i18next"
import { castNumber } from "../../../lib/cast-number"
import { jsonResponse } from "../../../lib/json-response"
import { PriceListDateStatus, PriceListStatus } from "./constants"
import {
  PriceListCreateCurrencyPrice,
  PriceListCreateProductVariantSchema,
  PriceListCreateProductsSchema,
  PriceListUpdateProductsSchema,
  PriceListUpdateProductVariantsSchema,
  PriceListUpdateCurrencyPrice,
  PriceListUpdateRegionPrice,
} from "./schemas"

const getValues = (priceList: HttpTypes.AdminPriceList) => {
  const startsAt = priceList.starts_at
  const endsAt = priceList.ends_at

  const isExpired = endsAt ? new Date(endsAt) < new Date() : false
  const isScheduled = startsAt ? new Date(startsAt) > new Date() : false
  const isDraft = priceList.status === PriceListStatus.DRAFT

  return {
    isExpired,
    isScheduled,
    isDraft,
  }
}

export const getPriceListStatus = (
  t: TFunction<"translation">,
  priceList: HttpTypes.AdminPriceList
) => {
  const { isExpired, isScheduled, isDraft } = getValues(priceList)

  let text = t("priceLists.fields.status.options.active")
  let color: "red" | "grey" | "orange" | "green" = "green"
  let status: string = PriceListStatus.ACTIVE

  if (isDraft) {
    color = "grey"
    text = t("priceLists.fields.status.options.draft")
    status = PriceListStatus.DRAFT
  }

  if (isExpired) {
    color = "red"
    text = t("priceLists.fields.status.options.expired")
    status = PriceListDateStatus.EXPIRED
  }

  if (isScheduled) {
    color = "orange"
    text = t("priceLists.fields.status.options.scheduled")
    status = PriceListDateStatus.SCHEDULED
  }

  return {
    color,
    text,
    status,
  }
}

export const isProductRow = (
  row: HttpTypes.AdminProduct | HttpTypes.AdminProductVariant
): row is HttpTypes.AdminProduct => {
  return "variants" in row
}

const unitsOf = (units?: string | number) =>
  units ? castNumber(units) : undefined

const extractPricesFromVariants = (
  variantId: string,
  variant: PriceListCreateProductVariantSchema,
  regions: HttpTypes.AdminRegion[]
) => {
  const extractPriceDetails = (
    price: PriceListCreateCurrencyPrice,
    priceType: "region" | "currency",
    id: string
  ) => {
    const currencyCode =
      priceType === "currency"
        ? id
        : regions.find((r) => r.id === id)?.currency_code

    if (!currencyCode) {
      throw jsonResponse({ message: "Currency code not found" }, 400)
    }

    return {
      amount: castNumber(price.amount!),
      currency_code: currencyCode,
      variant_id: variantId,
      // Pagly: the cart reads a price's units from the price, never from a rule.
      min_quantity: unitsOf(price.min_quantity),
      max_quantity: unitsOf(price.max_quantity),
      rules: priceType === "region" ? { region_id: id } : undefined,
    }
  }

  const processPrices = (
    pricesMap:
      | Record<string, PriceListCreateCurrencyPrice[] | undefined>
      | undefined,
    priceType: "region" | "currency"
  ) => {
    return Object.entries(pricesMap || {}).flatMap(([id, prices]) => {
      return (prices || []).flatMap((price) =>
        price?.amount ? [extractPriceDetails(price, priceType, id)] : []
      )
    })
  }

  const currencyPrices = processPrices(variant.currency_prices, "currency")
  const conditionalCurrencyPrices = processPrices(
    variant.conditional_currency_prices,
    "currency"
  )
  const regionPrices = processPrices(variant.region_prices, "region")
  const conditionalRegionPrices = processPrices(
    variant.conditional_region_prices,
    "region"
  )

  return [
    ...currencyPrices,
    ...conditionalCurrencyPrices,
    ...regionPrices,
    ...conditionalRegionPrices,
  ]
}

export const exctractPricesFromProducts = (
  products: PriceListCreateProductsSchema,
  regions: HttpTypes.AdminRegion[]
) => {
  return Object.values(products).flatMap(({ variants }) =>
    Object.entries(variants).flatMap(([variantId, variant]) =>
      extractPricesFromVariants(variantId, variant, regions)
    )
  )
}

/** Pagly: the grid kept a price's units as a rule, which no cart matches, so nobody was charged it. */
const isKeptAsRule = ({ rules }: HttpTypes.AdminPriceListPrice) =>
  !!(rules?.min_quantity || rules?.max_quantity)

/** Those of the products on the screen, to delete: `initRecord` has them as new, so a save adds them as they should be. */
export const pricesKeptAsRules = (
  priceList: HttpTypes.AdminPriceList,
  products: HttpTypes.AdminProduct[]
) => {
  const variants = new Set(
    products.flatMap((product) => product.variants?.map(({ id }) => id) ?? [])
  )

  return (priceList.prices ?? [])
    .filter((price) => isKeptAsRule(price) && variants.has(price.variant_id))
    .map((price) => price.id)
}

export function initRecord(
  priceList: HttpTypes.AdminPriceList,
  products: HttpTypes.AdminProduct[]
): PriceListUpdateProductsSchema {
  const record: PriceListUpdateProductsSchema = {}

  const variantPrices = priceList.prices?.reduce((variants, price) => {
    const variantObject = variants[price.variant_id] || {}

    const isRegionPrice = !!price.rules?.region_id

    const minQuantity = price.min_quantity ?? price.rules?.min_quantity
    const maxQuantity = price.max_quantity ?? price.rules?.max_quantity
    const isTiered = !!(minQuantity || maxQuantity)
    const cell = {
      amount: price.amount.toString(),
      id: isKeptAsRule(price) ? undefined : price.id,
      min_quantity: minQuantity?.toString(),
      max_quantity: maxQuantity?.toString(),
    }

    if (isRegionPrice) {
      const regionId = price.rules.region_id as string
      const field = isTiered ? "conditional_region_prices" : "region_prices"
      ;(variantObject[field] = variantObject[field] || {})[regionId] = [
        ...(variantObject[field]?.[regionId] || []),
        cell,
      ]
    } else {
      const field = isTiered ? "conditional_currency_prices" : "currency_prices"
      ;(variantObject[field] = variantObject[field] || {})[
        price.currency_code
      ] = [...(variantObject[field]?.[price.currency_code] || []), cell]
    }

    variants[price.variant_id] = variantObject
    return variants
  }, {} as PriceListUpdateProductVariantsSchema)

  for (const product of products) {
    record[product.id] = {
      variants:
        product.variants?.reduce((variants, variant) => {
          const prices = variantPrices[variant.id] || {}
          variants[variant.id] = {
            currency_prices: prices.currency_prices || {},
            region_prices: prices.region_prices || {},
            conditional_currency_prices:
              prices.conditional_currency_prices || {},
            conditional_region_prices: prices.conditional_region_prices || {},
          }
          return variants
        }, {} as PriceListUpdateProductVariantsSchema) || {},
    }
  }

  return record
}

type PriceObject = {
  variantId: string
  currencyCode: string
  regionId?: string
  amount: number
  id?: string | null
  minQuantity?: number
  maxQuantity?: number
}

export function convertToPriceArray(
  data: PriceListUpdateProductsSchema,
  regions: HttpTypes.AdminRegion[]
) {
  const prices: PriceObject[] = []

  const regionCurrencyMap = regions.reduce((map, region) => {
    map[region.id] = region.currency_code
    return map
  }, {} as Record<string, string>)

  for (const [_productId, product] of Object.entries(data || {})) {
    const { variants } = product || {}

    for (const [variantId, variant] of Object.entries(variants || {})) {
      const {
        currency_prices: variantCurrencyPrices,
        region_prices: variantRegionPrices,
      } = variant || {}

      const processCurrencyPrices = (
        currencyPricesMap:
          | Record<string, PriceListUpdateCurrencyPrice[] | undefined>
          | undefined
      ) => {
        for (const [currencyCode, currencyPrices] of Object.entries(
          currencyPricesMap || {}
        )) {
          ;(
            (currencyPrices as PriceListUpdateCurrencyPrice[] | undefined) || []
          ).forEach((currencyPrice: PriceListUpdateCurrencyPrice) => {
            if (
              currencyPrice?.amount !== "" &&
              typeof currencyPrice?.amount !== "undefined"
            ) {
              prices.push({
                variantId,
                currencyCode,
                amount: castNumber(currencyPrice.amount),
                id: currencyPrice.id,
                minQuantity: currencyPrice.min_quantity
                  ? castNumber(currencyPrice.min_quantity)
                  : undefined,
                maxQuantity: currencyPrice.max_quantity
                  ? castNumber(currencyPrice.max_quantity)
                  : undefined,
              })
            }
          })
        }
      }

      processCurrencyPrices(variantCurrencyPrices)
      processCurrencyPrices(variant.conditional_currency_prices)

      const processRegionPrices = (
        regionPricesMap:
          | Record<string, PriceListUpdateRegionPrice[] | undefined>
          | undefined
      ) => {
        for (const [regionId, regionPrices] of Object.entries(
          regionPricesMap || {}
        )) {
          ;(
            (regionPrices as PriceListUpdateRegionPrice[] | undefined) || []
          ).forEach((regionPrice: PriceListUpdateRegionPrice) => {
            if (
              regionPrice?.amount !== "" &&
              typeof regionPrice?.amount !== "undefined"
            ) {
              prices.push({
                variantId,
                regionId,
                currencyCode: regionCurrencyMap[regionId],
                amount: castNumber(regionPrice.amount),
                id: regionPrice.id,
                minQuantity: regionPrice.min_quantity
                  ? castNumber(regionPrice.min_quantity)
                  : undefined,
                maxQuantity: regionPrice.max_quantity
                  ? castNumber(regionPrice.max_quantity)
                  : undefined,
              })
            }
          })
        }
      }

      processRegionPrices(variantRegionPrices)
      processRegionPrices(variant.conditional_region_prices)
    }
  }

  return prices
}

function createMapKey(obj: PriceObject) {
  if (obj.id) {
    return `id-${obj.id}`
  }
  return `${obj.variantId}-${obj.currencyCode}-${obj.regionId || "none"}-${
    obj.amount
  }-${obj.minQuantity || "none"}-${obj.maxQuantity || "none"}`
}

const buildPriceRules = ({ regionId }: PriceObject) =>
  regionId ? { region_id: regionId } : undefined

/** What the core tells a list's prices apart by. */
const useOf = (price: PriceObject) =>
  [
    price.variantId,
    price.currencyCode,
    price.regionId,
    price.minQuantity,
    price.maxQuantity,
  ].join(" ")

export function comparePrices(
  initialPrices: PriceObject[],
  newPrices: PriceObject[]
) {
  const pricesToUpdate: HttpTypes.AdminUpdatePriceListPrice[] = []
  const pricesToCreate: HttpTypes.AdminCreatePriceListPrice[] = []
  const added: PriceObject[] = []
  const removed: PriceObject[] = []

  // One without an id is not stored yet.
  const initialPriceMap = new Map(
    initialPrices
      .filter((price) => price.id)
      .map((price) => [createMapKey(price), price])
  )
  const newPriceMap = new Map(
    newPrices.map((price) => [createMapKey(price), price])
  )

  const update = (id: string, price: PriceObject) =>
    pricesToUpdate.push({
      id,
      variant_id: price.variantId,
      currency_code: price.currencyCode,
      amount: price.amount,
      rules: buildPriceRules(price),
    })

  for (const [key, price] of initialPriceMap) {
    const newPrice = newPriceMap.get(key)

    if (!newPrice || isNaN(newPrice.amount)) {
      removed.push(price)
    } else if (useOf(price) !== useOf(newPrice)) {
      removed.push(price)
      added.push(newPrice)
    } else if (price.amount !== newPrice.amount) {
      update(price.id!, newPrice)
    }
  }

  for (const [key, price] of newPriceMap) {
    if (!initialPriceMap.has(key)) {
      added.push(price)
    }
  }

  // Pagly: the core takes a price for the same units as the one it has, and
  // runs a save's adds and deletes side by side. So one that takes the units
  // of a removed one changes that one, whichever would have come first.
  for (const price of added) {
    const same = removed.findIndex((one) => useOf(one) === useOf(price))

    if (same >= 0) {
      update(removed.splice(same, 1)[0].id!, price)
    } else {
      pricesToCreate.push({
        variant_id: price.variantId,
        currency_code: price.currencyCode,
        amount: price.amount,
        min_quantity: price.minQuantity,
        max_quantity: price.maxQuantity,
        rules: buildPriceRules(price),
      })
    }
  }

  return {
    pricesToDelete: removed.map((price) => price.id!),
    pricesToCreate,
    pricesToUpdate,
  }
}

export function sortPrices(
  data: PriceListUpdateProductsSchema,
  initialValue: PriceListUpdateProductsSchema,
  regions: HttpTypes.AdminRegion[]
) {
  const initialPrices = convertToPriceArray(initialValue, regions)
  const newPrices = convertToPriceArray(data, regions)

  return comparePrices(initialPrices, newPrices)
}

export function formatQuantityPrices(
  prices: {
    amount?: string
    min_quantity?: string | null
    max_quantity?: string | null
    id?: string
  }[]
): PriceListUpdateCurrencyPrice[] {
  return prices
    .filter((p) => p.amount && p.amount.trim() !== "")
    .map((p) => ({
      ...p,
      amount: castNumber(p.amount!),
      min_quantity: p.min_quantity ? castNumber(p.min_quantity) : undefined,
      max_quantity: p.max_quantity ? castNumber(p.max_quantity) : undefined,
    }))
}

/**
 * The regions the price list already prices (tiered prices included). Their
 * columns always show in the price list grids.
 */
export const getPriceListRegionIds = (
  priceList: Pick<HttpTypes.AdminPriceList, "prices">
): string[] => {
  const ids = new Set<string>()

  for (const price of priceList.prices ?? []) {
    const regionId = (price as { rules?: Record<string, unknown> }).rules
      ?.region_id
    if (typeof regionId === "string" && regionId) {
      ids.add(regionId)
    }
  }

  return [...ids]
}
