import { formatProvider } from "./format-provider"

/** Pagly: a payment made by hand reads as such, never by its provider id. */
export const paymentMethodLabel = (
  manualLabel: string,
  providerId: string
): string =>
  providerId === "pp_system_default" ? manualLabel : formatProvider(providerId)
