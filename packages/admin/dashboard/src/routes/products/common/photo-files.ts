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

const TYPES = new Map(Object.entries({ ...PICTURE_TYPES, ...VIDEO_TYPES }))

/** Pagly: what a file input offers for a product's photos: what `asPhoto` takes. */
export const PHOTO_ACCEPT = [
  ...[...TYPES.keys()].map((extension) => `.${extension}`),
  ...new Set(TYPES.values()),
].join(",")

/**
 * Pagly: the file as a photo or video a product can have, or null when it is
 * neither. The extension decides, as it does for a stored one (`isVideoUrl`);
 * a picture without a known one goes by its type. A browser that gives the
 * file no type gets the extension's. A HEIC is not taken: the store keeps it
 * as it is, and most browsers can't show one.
 */
export const asPhoto = (file: File): File | null => {
  const extension = file.name.split(".").pop()!.toLowerCase()
  const type = TYPES.get(extension)

  if (type) {
    return file.type ? file : new File([file], file.name, { type })
  }

  return Object.values(PICTURE_TYPES).includes(file.type) ? file : null
}
