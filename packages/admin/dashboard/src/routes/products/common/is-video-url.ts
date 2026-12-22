import { linkedVideoOf } from "./linked-video"

const VIDEO_EXTENSION = /\.(mp4|m4v|mov|webm)$/i

/**
 * Pagly: whether a product photo's address is a video's, by its file's
 * extension, as the product module decides the main photo. A YouTube or
 * Vimeo video linked among the photos is a video too.
 */
export const isVideoUrl = (url: string | null | undefined): boolean => {
  if (!url) {
    return false
  }

  const path = url.split(/[?#]/)[0]

  return VIDEO_EXTENSION.test(path) || linkedVideoOf(url) !== null
}

/**
 * Pagly: the address of a product's main photo: its first picture, past any
 * video in front of it; null when it has none.
 */
export const firstPictureUrl = (
  media: { url: string }[] | null | undefined
): string | null => (media ?? []).find((item) => !isVideoUrl(item.url))?.url ?? null

/**
 * Pagly: a product's photos with the main photo marked: the first picture.
 */
export const markMainPhoto = <T extends { url: string }>(
  media: T[]
): (T & { isThumbnail: boolean })[] => {
  const main = firstPictureUrl(media)
  let marked = false

  return media.map((item) => {
    const isThumbnail = !marked && item.url === main
    marked ||= isThumbnail
    return { ...item, isThumbnail }
  })
}
