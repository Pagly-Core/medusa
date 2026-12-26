import { usePlatformPages } from "../../../../hooks/api/tenants"

/** The provider core links to every region, for the payments recorded by hand. */
const SYSTEM_PAYMENT_PROVIDER = "pp_system_default"

/**
 * Pagly: the payment providers of a region, as the person signed in sees
 * them. A store isn't shown the system one: it has to stay on the region,
 * but no shopper pays with it. Any other provider takes payments and shows.
 */
export const useShownPaymentProviders = <T extends { id: string }>(
  providers: T[] | null | undefined
): T[] => {
  const { regionSystemProvider } = usePlatformPages()

  return (providers ?? []).filter(
    ({ id }) => regionSystemProvider || id !== SYSTEM_PAYMENT_PROVIDER
  )
}
