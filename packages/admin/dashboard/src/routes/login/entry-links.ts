/**
 * Pagly: what the sign-in takes from outside the admin, each from an address
 * the admin build names (admin-bundler); without one, that part is left out.
 *
 * - The link to create a store goes to the catalog store, the store on the
 *   storefronts apex that hosts "Crear tienda" (pagly-staging.link on uat,
 *   pagly.app in production): `ADMIN_PAGLY_ENTRY_URL`, `__PAGLY_ENTRY_URL__`.
 * - The capybara plays from Pagly's media CDN (cdn.<storefronts>), under its
 *   platform files (`platform/entry/v1/`): `ADMIN_PAGLY_MEDIA_URL`,
 *   `__PAGLY_MEDIA_URL__`. The owner chose these two sources on 2026-12-20.
 */

export type EntryShape = "tall" | "wide"

export type EntryFilm = {
  /** The film's first frame: shown while it loads and under reduced motion. */
  poster: string
  webm: string
  mp4: string
}

// Where the sign-in's films sit on the media CDN; a new cut gets a new version.
const FILMS_PATH = "platform/entry/v1"

const origin = (value: string | undefined): string | null => {
  const trimmed = typeof value === "string" ? value.trim() : ""

  return trimmed ? trimmed.replace(/\/+$/, "") : null
}

/** The catalog's sign-up page; the store answers it in the visitor's country. */
export const signupHref = (): string | null => {
  const catalog = origin(
    typeof __PAGLY_ENTRY_URL__ === "string" ? __PAGLY_ENTRY_URL__ : undefined
  )

  return catalog ? `${catalog}/crear-tienda` : null
}

/**
 * The capybara with the mate: tall for the column on a wide screen, wide for
 * the card's banner on a phone.
 */
export const entryFilm = (shape: EntryShape): EntryFilm | null => {
  const media = origin(
    typeof __PAGLY_MEDIA_URL__ === "string" ? __PAGLY_MEDIA_URL__ : undefined
  )
  if (!media) {
    return null
  }

  const base = `${media}/${FILMS_PATH}/mate-${shape}`

  return { poster: `${base}.webp`, webm: `${base}.webm`, mp4: `${base}.mp4` }
}
