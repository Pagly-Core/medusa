/**
 * Pagly: a public YouTube or Vimeo video a merchant links among a product's
 * photos (pagly-app row 8). The store keeps it in one form per provider, and
 * a picture of it (`pagly_poster` on the photo's record) so nothing is loaded
 * from the provider until a shopper presses play. pagly-app's
 * `linkedVideoFromLink` is the source of these rules; the product module's
 * `__fixtures__/linked-videos.json`, a copy of its list, holds this copy to
 * the same cases.
 */
export type LinkedVideoHost = "youtube" | "vimeo"

/** A linked video: its provider, its id and the one form the store keeps. */
export type LinkedVideo = { host: LinkedVideoHost; id: string; url: string }

const IDS: Readonly<Record<LinkedVideoHost, RegExp>> = {
  youtube: /^[A-Za-z0-9_-]{11}$/,
  vimeo: /^\d{6,12}$/,
}

/** The one form the store keeps a linked video's address in, by provider. */
const STORED: Readonly<Record<LinkedVideoHost, RegExp>> = {
  youtube: /^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})$/,
  vimeo: /^https:\/\/vimeo\.com\/(\d{6,12})$/,
}

const STORED_FORM: Readonly<Record<LinkedVideoHost, (id: string) => string>> = {
  youtube: (id) => `https://www.youtube.com/watch?v=${id}`,
  vimeo: (id) => `https://vimeo.com/${id}`,
}

/** The provider's name as the admin shows it. */
export const LINKED_VIDEO_HOST_NAMES: Readonly<Record<LinkedVideoHost, string>> = {
  youtube: "YouTube",
  vimeo: "Vimeo",
}

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
])
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com"])
/** A YouTube page whose second part is the video's id. */
const YOUTUBE_PAGES = new Set(["shorts", "embed", "live"])

const linked = (host: LinkedVideoHost, id: string): LinkedVideo | null =>
  IDS[host].test(id) ? { host, id, url: STORED_FORM[host](id) } : null

/** A Vimeo video, unless its link carries the key an unlisted video is shared with. */
const vimeo = (id: string, link: URL): LinkedVideo | null =>
  link.searchParams.has("h") ? null : linked("vimeo", id)

/**
 * A pasted link as the store keeps it. A private video, a playlist, a page
 * that isn't a video and any other site are none.
 */
export const linkedVideoFromLink = (given: string): LinkedVideo | null => {
  const text = given.trim()

  if (!text || text.length > 1000) {
    return null
  }

  let link: URL

  try {
    // A link pasted without its scheme ("youtu.be/…") is a web address.
    link = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }

  if (
    (link.protocol !== "https:" && link.protocol !== "http:") ||
    link.username ||
    link.password ||
    link.port
  ) {
    return null
  }

  const host = link.hostname.toLowerCase()
  const parts = link.pathname.split("/").filter(Boolean)

  if (YOUTUBE_HOSTS.has(host)) {
    if (parts.length === 1 && parts[0] === "watch") {
      return linked("youtube", link.searchParams.get("v") ?? "")
    }

    return parts.length === 2 && YOUTUBE_PAGES.has(parts[0])
      ? linked("youtube", parts[1])
      : null
  }

  if (host === "youtu.be") {
    return parts.length === 1 ? linked("youtube", parts[0]) : null
  }

  if (VIMEO_HOSTS.has(host)) {
    // vimeo.com/<id>, or a channel's: a part after the id is an unlisted video's key.
    if (parts.length === 1) {
      return vimeo(parts[0], link)
    }

    return parts.length === 3 && parts[0] === "channels"
      ? vimeo(parts[2], link)
      : null
  }

  if (host === "player.vimeo.com") {
    return parts.length === 2 && parts[0] === "video"
      ? vimeo(parts[1], link)
      : null
  }

  return null
}

/** A product photo's address as a linked video, in its kept form; anything else is none. */
export const linkedVideoOf = (
  url: string | null | undefined
): LinkedVideo | null => {
  if (!url) {
    return null
  }

  for (const host of Object.keys(STORED) as LinkedVideoHost[]) {
    const id = STORED[host].exec(url)?.[1]

    if (id) {
      return { host, id, url }
    }
  }

  return null
}

/**
 * The address of the picture the store kept of a linked video, as its
 * photo's record names it (`pagly_poster`: the store's own file, on the
 * web); none until pagly-app has fetched it.
 */
export const linkedVideoPoster = (metadata: unknown): string | null => {
  const poster = (metadata as Record<string, unknown> | null | undefined)
    ?.pagly_poster as { file_id?: unknown; url?: unknown } | undefined

  return typeof poster?.file_id === "string" &&
    poster.file_id &&
    typeof poster.url === "string" &&
    /^https?:\/\//.test(poster.url)
    ? poster.url
    : null
}
