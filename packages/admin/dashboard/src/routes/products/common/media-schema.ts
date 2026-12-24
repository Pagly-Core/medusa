import { z } from "zod"

export const MediaSchema = z.object({
  id: z.string().optional(),
  url: z.string(),
  isThumbnail: z.boolean(),
  file: z.any().nullable(), // File
  // Pagly: the photo's words in the media library; left out until the field
  // is filled, so an untouched photo never writes.
  alt: z.string().max(125).optional(),
})

export const EditProductMediaSchema = z.object({
  media: z.array(MediaSchema),
})

export type EditProductMediaSchemaType = z.infer<typeof EditProductMediaSchema>
