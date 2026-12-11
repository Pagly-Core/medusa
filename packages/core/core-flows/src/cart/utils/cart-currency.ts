import type { MedusaContainer } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"

/**
 * Pagly: a cart may be in any currency the store supports, not only its
 * region's. A store that sells in pesos and dollars ships to Uruguay from one
 * region and charges a cart of dollar products in dollars.
 */
export function cartCurrencyAllowed({
  currency,
  regionCurrency,
  storeCurrencies,
}: {
  currency: string
  regionCurrency: string
  storeCurrencies: string[]
}): boolean {
  const code = currency.toLowerCase()

  return (
    code === regionCurrency.toLowerCase() ||
    storeCurrencies.some((supported) => supported.toLowerCase() === code)
  )
}

/**
 * Pagly: the currency a cart update leaves the cart in: the one the update
 * names; otherwise the new region's when the region changes; otherwise the
 * cart's own. Upstream always took the region's, which put a cart in another
 * currency back in the region's on any update.
 */
export function nextCartCurrency({
  requested,
  regionCurrency,
  cartCurrency,
  regionIsNew,
}: {
  requested?: string | null
  regionCurrency: string
  cartCurrency?: string | null
  regionIsNew: boolean
}): string {
  if (requested) {
    return requested.toLowerCase()
  }

  return (
    regionIsNew || !cartCurrency ? regionCurrency : cartCurrency
  ).toLowerCase()
}

/**
 * Pagly: throws unless the cart may be in `currency`. The store's currencies
 * are read only for a currency other than the region's.
 */
export async function assertCartCurrency(
  container: MedusaContainer,
  currency: string,
  regionCurrency: string
): Promise<void> {
  if (currency.toLowerCase() === regionCurrency.toLowerCase()) {
    return
  }

  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: stores } = await query.graph({
    entity: "store",
    fields: ["supported_currencies.currency_code"],
  })
  const storeCurrencies = (stores ?? []).flatMap((store: any) =>
    (store.supported_currencies ?? []).map(
      (supported: { currency_code: string }) => supported.currency_code
    )
  )

  if (!cartCurrencyAllowed({ currency, regionCurrency, storeCurrencies })) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Currency code ${currency} is neither the region's currency code ${regionCurrency} nor one of the store's currencies`
    )
  }
}
