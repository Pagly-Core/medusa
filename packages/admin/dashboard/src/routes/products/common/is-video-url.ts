/** Pagly: the videos a product can have, by their file's extension. */
export const VIDEO_TYPES = {
  mp4: "video/mp4",
  m4v: "video/x-m4v",
  mov: "video/quicktime",
  webm: "video/webm",
}

const VIDEO_EXTENSION = new RegExp(
  `\\.(${Object.keys(VIDEO_TYPES).join("|")})$`,
  "i"
)

/**
 * Pagly: whether a product photo's address is a video's, by its file's
 * extension, as the product module decides the main photo.
 */
export const isVideoUrl = (url: string | null | undefined): boolean => {
  if (!url) {
    return false
  }

  const path = url.split(/[?#]/)[0]

  return VIDEO_EXTENSION.test(path)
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
