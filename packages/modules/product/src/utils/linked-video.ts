/**
 * Pagly: a YouTube or Vimeo video a merchant linked among a product's photos
 * (pagly-app row 8). The store keeps each in one form per provider, written
 * by pagly-app's tools and the dashboard's media form; this module only
 * needs to know one when it sees it, so it is never the main photo.
 * `__fixtures__/linked-videos.json` (a copy of pagly-app's list) holds the
 * forms to pagly-app's.
 */
export type LinkedVideoHost = "youtube" | "vimeo"

/** The one form the store keeps a linked video's address in, by provider. */
export const LINKED_VIDEO_STORED: Readonly<Record<LinkedVideoHost, RegExp>> = {
  youtube: /^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})$/,
  vimeo: /^https:\/\/vimeo\.com\/(\d{6,12})$/,
}

/** Whether a product photo's address is a linked video's, in its kept form. */
export const isLinkedVideoUrl = (url: string | null | undefined): boolean =>
  !!url && Object.values(LINKED_VIDEO_STORED).some((form) => form.test(url))
