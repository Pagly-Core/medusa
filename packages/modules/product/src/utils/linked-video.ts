/** Pagly: a product's linked YouTube or Vimeo video (red: not written yet). */
export type LinkedVideoHost = "youtube" | "vimeo"

export const LINKED_VIDEO_STORED: Readonly<Partial<Record<LinkedVideoHost, RegExp>>> = {}

export const isLinkedVideoUrl = (_url: string | null | undefined): boolean => false
