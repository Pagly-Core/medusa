import { useMemo } from "react"

import { ClaimUnits, getUnitsKeptByClaims } from "../lib/rma"
import { useClaims } from "./api/claims"

/** Pagly: by line, the units its claims left with the customer: they never come back. */
export const useUnitsKeptByClaims = (
  orderId: string
): Record<string, number> => {
  const { claims } = useClaims({
    order_id: orderId,
    limit: 999,
    fields: "id,canceled_at,*claim_items,return.canceled_at,*return.items",
  })

  return useMemo(
    () => getUnitsKeptByClaims((claims ?? []) as unknown as ClaimUnits[]),
    [claims]
  )
}
