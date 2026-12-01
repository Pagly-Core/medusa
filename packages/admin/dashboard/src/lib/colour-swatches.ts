/**
 * Pagly: colour names a merchant writes as option values, accent-free and
 * lower case, to the colour a dot draws. A value not here has no dot: a wrong
 * colour is worse than none. The storefront's list (b2c-1
 * src/lib/util/product-card.ts) is the same plus the neon pair; keep the two
 * alike.
 */
const COLOURS: Record<string, string> = {
  negro: "#111111", black: "#111111",
  blanco: "#ffffff", white: "#ffffff",
  crudo: "#efe6d2", natural: "#e8dcc4", crema: "#f3ead8", cream: "#f3ead8", ivory: "#f3ead8", marfil: "#f3ead8",
  gris: "#9ca3af", gray: "#9ca3af", grey: "#9ca3af", "gris oscuro": "#4b5563", grafito: "#3f3f46", charcoal: "#3f3f46",
  beige: "#d6c7a8", arena: "#d8c8a8", sand: "#d8c8a8", camel: "#b08350", tostado: "#a0743f",
  marron: "#5b3a29", brown: "#5b3a29", chocolate: "#4a2c1d", cafe: "#5b3a29", suela: "#8b5a2b",
  azul: "#1e3a8a", blue: "#1e3a8a", "azul marino": "#1e2a44", marino: "#1e2a44", navy: "#1e2a44",
  celeste: "#93c5fd", "light blue": "#93c5fd", denim: "#3b5b8c", jean: "#3b5b8c",
  rojo: "#b91c1c", red: "#b91c1c", bordo: "#6b1d2a", borgona: "#6b1d2a", burgundy: "#6b1d2a",
  verde: "#166534", green: "#166534", oliva: "#6b6b2a", olive: "#6b6b2a", "verde militar": "#4b5320", salvia: "#9caf88", sage: "#9caf88",
  rosa: "#f4a7b9", pink: "#f4a7b9", "rosa viejo": "#c48b8b", fucsia: "#c026d3", fuchsia: "#c026d3",
  violeta: "#6d28d9", purple: "#6d28d9", lila: "#c4b5fd", lilac: "#c4b5fd",
  amarillo: "#facc15", yellow: "#facc15", mostaza: "#c9a227", mustard: "#c9a227",
  naranja: "#ea580c", orange: "#ea580c", terracota: "#b45a3c", ladrillo: "#9c4a2f",
  dorado: "#c9a227", oro: "#c9a227", gold: "#c9a227", plateado: "#c0c0c0", plata: "#c0c0c0", silver: "#c0c0c0",
  "rosa neon": "#ff1493", "neon pink": "#ff1493", "verde neon": "#22ee22", "neon green": "#22ee22",
}

/** What a merchant calls the colour option. */
export const COLOUR_OPTION = /^(colou?r|colores?)$/i

/** A name or value as the store compares them: accent-free, trimmed, lower case. */
export const plain = (text: string) =>
  text.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase()

/** The colour a value draws, or null when the name isn't a known colour. */
export const swatchHex = (value: string): string | null =>
  COLOURS[plain(value)] ?? null

export const isColourOption = (title: string | null | undefined) =>
  COLOUR_OPTION.test(plain(title ?? ""))
