import { z } from "@medusajs/framework/zod"
export const pricingContextResult = z.record(z.string(), z.any()).optional()
// Pagly: per-line add-on amounts (Personalización), one per item, in the cart currency.
export const unitPriceAdditionsResult = z
  .array(z.number().finite().nonnegative())
  .optional()
// Pagly: a setMissingPrices handler's prices, by line id or by variant id.
export const missingPricesResult = z
  .record(
    z.string(),
    z.object({
      calculated_amount: z.number().finite().nonnegative(),
      original_amount: z.number().finite().nonnegative().optional(),
      price_list_type: z.string().nullable().optional(),
      is_calculated_price_tax_inclusive: z.boolean().optional(),
    })
  )
  .optional()
export const shippingOptionsContextResult = z
  .record(z.string(), z.any())
  .optional()
export const promotionContextResult = z.record(z.string(), z.any()).optional()
export const taxLineContextResult = z.record(z.string(), z.any()).optional()
export const calculatedShippingPricingContextResult = z
  .record(z.string(), z.any())
  .optional()
