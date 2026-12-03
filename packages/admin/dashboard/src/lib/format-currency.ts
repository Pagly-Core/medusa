import { getAmountLocale } from "./money-amount-helpers"

// Pagly: in the admin's language (F29-75).
export const formatCurrency = (amount: number, currency: string) => {
  return new Intl.NumberFormat(getAmountLocale(), {
    style: "currency",
    currency,
    signDisplay: "auto",
  }).format(amount)
}
