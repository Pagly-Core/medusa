/**
 * Pagly: what the sign-in takes from the catalog store, the store on the
 * storefronts apex that hosts "Crear tienda" (pagly-staging.link on uat,
 * pagly.app in production). The admin build names its address in
 * `ADMIN_PAGLY_ENTRY_URL` (admin-bundler), as `__PAGLY_ENTRY_URL__`. With no
 * address the sign-in shows neither the link nor the capybara.
 */

export type EntryShape = "tall" | "wide"

export type EntryFilm = {
  /** The film's first frame: shown while it loads and under reduced motion. */
  poster: string
  webm: string
  mp4: string
}

const entryOrigin = (): string | null => {
  const value =
    typeof __PAGLY_ENTRY_URL__ === "string" ? __PAGLY_ENTRY_URL__.trim() : ""

  return value ? value.replace(/\/+$/, "") : null
}

/** The catalog's sign-up page; the store answers it in the visitor's country. */
export const signupHref = (): string | null => {
  const origin = entryOrigin()

  return origin ? `${origin}/crear-tienda` : null
}

/**
 * The capybara with the mate, as the catalog serves it beside its own entry
 * films: tall for the column on a wide screen, wide for the card's banner.
 */
export const entryFilm = (shape: EntryShape): EntryFilm | null => {
  const origin = entryOrigin()
  if (!origin) {
    return null
  }

  const base = `${origin}/onboarding/capybara/entry/mate-${shape}`

  return { poster: `${base}.webp`, webm: `${base}.webm`, mp4: `${base}.mp4` }
}
