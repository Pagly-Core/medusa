import { z } from "zod"

export const CreateFulfillmentSchema = z.object({
  quantity: z.record(z.string(), z.number()),
  // Pagly: asked for by the form itself, along with the shipping option.
  location_id: z.string().optional(),
  shipping_option_id: z.string().optional(),
  send_notification: z.boolean().optional(),
})
