import {
  ApplicationMethodType,
  PromotionType,
} from "@medusajs/framework/utils"

/** The computed line attribute an offer's own percentage for that line comes in. */
export const OFFER_PERCENTAGE_ATTRIBUTE = "pagly_offer_percentage"

type PromotionValue = {
  type?: string
  application_method?: { type?: string; value?: unknown } | null
}

/**
 * Pagly: what a promotion's value is on one line. An offer that sells a set at
 * a fixed price takes a different percentage off each configuration of it:
 * whoever computes the context works it out and the line carries it. Every
 * other promotion, and an offer's line that says none, has the promotion's.
 */
export const promotionValueOn = <T>(
  promotion: PromotionValue,
  line: Record<string, unknown>,
  value: T
): T | number => {
  const own = line[OFFER_PERCENTAGE_ATTRIBUTE]
  return promotion.type === PromotionType.OFFER &&
    promotion.application_method?.type === ApplicationMethodType.PERCENTAGE &&
    typeof own === "number" &&
    own > 0 &&
    own <= 100
    ? own
    : value
}
