import { clx } from "@medusajs/ui"
import { ReactNode, createContext, useContext, useSyncExternalStore } from "react"
import { useTranslation } from "react-i18next"

import { PAGLY_BLUE, PAGLY_ISOTYPE } from "../../../components/common/pagly-brand"
import { SUPPORTED_LANGUAGES, saveLanguage } from "../../../i18n/config"
import { EntryShape, entryFilm } from "../entry-links"

/**
 * Pagly: the frame around the sign-in, as the Companion App Figma's entry
 * frames draw it (2026-12-20), the same as the catalog's "Crear tienda"
 * around it. A 60px top bar with the isotype and the language switch; below
 * it, on a wide screen, the capybara fills the left half and the card sits
 * in the middle of the right half, on three faint glows. On a phone the
 * column goes and the card wears the capybara as a 200px banner.
 */

// Where the capybara moves from the banner to the column.
const COLUMN_QUERY = "(min-width: 1024px)"
const REDUCED_QUERY = "(prefers-reduced-motion: reduce)"

// The frames' own values: the lilac the films are shot on (the poster's own
// ground, so the column and the film meet without a seam), and the glows
// beside the card (the brand blue, a green and a lime).
const MEDIA_GROUND = "#e5d8f1"
const CANVAS_GLOWS = [
  "radial-gradient(circle 537px at 100% 100%, rgba(83, 113, 233, 0.15), rgba(83, 113, 233, 0.05) 50%, rgba(83, 113, 233, 0))",
  "radial-gradient(288px 342px at 100% 0%, rgba(39, 125, 83, 0.2), rgba(39, 125, 83, 0.05) 50%, rgba(39, 125, 83, 0))",
  "radial-gradient(488px 580px at 0% 100%, rgba(209, 227, 74, 0.2), rgba(209, 227, 74, 0.05) 50%, rgba(209, 227, 74, 0))",
].join(", ")

// The languages by their own names: each reads the same in every language.
const LANGUAGE_NAMES: Record<string, string> = {
  es: "Español",
  en: "English",
}

const canMatch = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function"

const useQuery = (query: string): boolean | null =>
  useSyncExternalStore(
    (onChange) => {
      if (!canMatch()) {
        return () => {}
      }
      const list = window.matchMedia(query)
      list.addEventListener?.("change", onChange)
      return () => list.removeEventListener?.("change", onChange)
    },
    () => (canMatch() ? window.matchMedia(query).matches : null),
    () => null
  )

// Whether the page has the capybara at all: only with the catalog's address.
const HasMediaContext = createContext(false)

export const EntryShell = ({ children }: { children: ReactNode }) => {
  const hasMedia = entryFilm("tall") !== null

  return (
    <HasMediaContext.Provider value={hasMedia}>
      <div className="bg-ui-bg-base flex min-h-dvh w-full flex-col">
        <EntryTopBar />
        <div className="flex flex-1 items-stretch">
          {hasMedia && (
            <div
              className="relative hidden w-1/2 shrink-0 overflow-hidden lg:block"
              style={{ backgroundColor: MEDIA_GROUND }}
            >
              <EntryMedia shape="tall" />
            </div>
          )}
          <div
            className="flex min-w-0 flex-1 items-start justify-center px-4 py-6 sm:px-6 lg:items-center lg:px-[100px] lg:py-[50px]"
            style={{ backgroundImage: CANVAS_GLOWS }}
          >
            {children}
          </div>
        </div>
      </div>
    </HasMediaContext.Provider>
  )
}

const EntryTopBar = () => {
  const { t, i18n } = useTranslation()
  const current = (i18n.resolvedLanguage ?? i18n.language ?? "es").split("-")[0]

  return (
    <header className="bg-ui-bg-base border-ui-border-base flex h-[60px] shrink-0 items-center justify-between border-b px-4 sm:px-6">
      <span className="flex items-center gap-x-2">
        <svg
          viewBox={PAGLY_ISOTYPE.viewBox}
          aria-hidden="true"
          focusable="false"
          className="size-[30px]"
        >
          <path d={PAGLY_ISOTYPE.d} fill={PAGLY_BLUE} />
        </svg>
        <span className="txt-compact-medium-plus text-ui-fg-base">Pagly</span>
      </span>
      <div
        role="group"
        aria-label={t("login.language")}
        className="bg-ui-bg-component shadow-borders-base flex rounded-md p-0.5"
      >
        {SUPPORTED_LANGUAGES.map((code) => {
          const active = code === current
          return (
            <button
              key={code}
              type="button"
              aria-pressed={active}
              onClick={() => {
                if (active) {
                  return
                }
                i18n.changeLanguage(code)
                saveLanguage(i18n, code)
              }}
              className={clx(
                "txt-compact-small-plus rounded px-2.5 py-1 outline-none transition-fg focus-visible:shadow-borders-focus",
                active
                  ? "bg-ui-bg-base text-ui-fg-base shadow-elevation-card-rest"
                  : "text-ui-fg-muted hover:text-ui-fg-subtle"
              )}
            >
              {LANGUAGE_NAMES[code] ?? code}
            </button>
          )
        })}
      </div>
    </header>
  )
}

/**
 * The sign-in's card: the frames' 500px wide, its sections divided by the admin's
 * hairline, and on a phone the capybara as its banner on top.
 */
export const EntryCard = ({ children }: { children: ReactNode }) => {
  const hasMedia = useContext(HasMediaContext)

  return (
    <div className="bg-ui-bg-base shadow-elevation-card-rest divide-ui-border-base flex w-full max-w-[500px] flex-col divide-y overflow-hidden rounded-xl">
      {hasMedia && (
        <div
          className="relative h-[200px] shrink-0 overflow-hidden lg:hidden"
          style={{ backgroundColor: MEDIA_GROUND }}
        >
          <EntryMedia shape="wide" />
        </div>
      )}
      {children}
    </div>
  )
}

/**
 * The capybara with the mate: its film over its still, or the still alone
 * under reduced motion. The tall film (3:4, the capybara standing on its
 * bottom edge) is shown whole, on the column's bottom: covering the column
 * cut its head off on a large screen (the merchant, 2026-12-20), and its
 * ground is the column's. The phone's banner still covers its card. Only the shape on screen plays: display:none does
 * not stop an autoplay video from downloading, so the hidden shape draws
 * its still, lazily loaded.
 */
const EntryMedia = ({ shape }: { shape: EntryShape }) => {
  const { t } = useTranslation()
  const column = useQuery(COLUMN_QUERY)
  const reduce = useQuery(REDUCED_QUERY)
  const film = entryFilm(shape)
  if (!film) {
    return null
  }

  const shown = column === null ? null : column ? "tall" : "wide"
  const playing = reduce === false && shown === shape
  const fit = clx(
    "absolute inset-0 h-full w-full",
    shape === "tall" ? "object-contain object-bottom" : "object-cover object-center"
  )

  return (
    <div role="img" aria-label={t("login.media")} className="absolute inset-0">
      {playing ? (
        <video
          className={fit}
          autoPlay
          muted
          playsInline
          loop
          preload="auto"
          poster={film.poster}
          disablePictureInPicture
        >
          <source src={film.webm} type='video/webm; codecs="vp9"' />
          <source src={film.mp4} type="video/mp4" />
        </video>
      ) : (
        <img src={film.poster} alt="" loading="lazy" className={fit} />
      )}
    </div>
  )
}
