import { VIDEO_TYPES } from "./is-video-url"

/** Pagly: the pictures any shopper's browser shows, by their file's extension. */
const PICTURE_TYPES = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
}

const offered = (types: Record<string, string>) => [
  ...Object.keys(types).map((extension) => `.${extension}`),
  ...new Set(Object.values(types)),
]

/** Pagly: what a file input offers for a product's photos: what `asPhoto` takes. */
export const PHOTO_ACCEPT = offered({ ...PICTURE_TYPES, ...VIDEO_TYPES })

/** Pagly: the same as types alone, the way the store's media library is asked. */
export const PHOTO_MIME_TYPES = PHOTO_ACCEPT.filter((t) => t.includes("/"))

/** Pagly: the same for a box that takes no videos: what `asPicture` takes. */
export const PICTURE_ACCEPT = offered(PICTURE_TYPES)
export const PICTURE_EXTENSIONS = Object.keys(PICTURE_TYPES).map((e) => `.${e}`)

const asOneOf = (types: Record<string, string>, file: File): File | null => {
  const extension = file.name.split(".").pop()!.toLowerCase()

  if (Object.keys(types).includes(extension)) {
    return file.type
      ? file
      : new File([file], file.name, { type: types[extension] })
  }

  return Object.values(PICTURE_TYPES).includes(file.type) ? file : null
}

/**
 * Pagly: the file as a photo or video a product can have, or null when it is
 * neither. The extension decides, as it does for a stored one (`isVideoUrl`);
 * a picture without a known one goes by its type. A browser that gives the
 * file no type gets the extension's. A HEIC is not taken: the store keeps it
 * as it is, and most browsers can't show one.
 */
export const asPhoto = (file: File) =>
  asOneOf({ ...PICTURE_TYPES, ...VIDEO_TYPES }, file)

/** Pagly: `asPhoto` for a box that takes no videos. */
export const asPicture = (file: File) => asOneOf(PICTURE_TYPES, file)
