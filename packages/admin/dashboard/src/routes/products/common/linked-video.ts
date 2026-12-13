/** Pagly: a product's linked YouTube or Vimeo video (red: not written yet). */
export type LinkedVideoHost = "youtube" | "vimeo"

export type LinkedVideo = { host: LinkedVideoHost; id: string; url: string }

export const linkedVideoFromLink = (_given: string): LinkedVideo | null => null

export const linkedVideoOf = (_url: string | null | undefined): LinkedVideo | null => null

export const linkedVideoPoster = (_metadata: unknown): string | null => null
