import { readFileSync } from "fs"
import path from "path"

/**
 * Pagly: the admin draws Medusa's own font everywhere (user, 2026-12-21:
 * "Can you keep the default medusa font everywhere instead of this new
 * font?"). The dashboard ships Inter only at the weights its index.css loads,
 * so any heavier weight makes the browser fake a bold Inter that reads as
 * another font. These helpers find the weights a piece of the admin asks for.
 * The plugin's admin has the same helpers (`@pagly/storefront` admin,
 * __tests__/font-weights.ts).
 */

/** The Inter weights the dashboard ships a face for, read from its index.css. */
export const SHIPPED_FONT_WEIGHTS: number[] = (() => {
  const css = readFileSync(path.resolve(__dirname, "../../index.css"), "utf8")
  return [...css.matchAll(/@font-face\s*{([^}]*)}/g)]
    .filter(([, body]) => /font-family:\s*"Inter"/.test(body))
    .map(([, body]) => Number(/font-weight:\s*(\d+)/.exec(body)?.[1]))
})()

const NAMED_CLASSES: Record<string, number> = {
  thin: 100,
  extralight: 200,
  light: 300,
  normal: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
  extrabold: 800,
  black: 900,
}

const NAMED_CSS: Record<string, number> = {
  normal: 400,
  bold: 700,
  bolder: 700,
}

// A class after a space, quote or variant (`sm:`), with Tailwind's important
// mark before (v3) or after (v4) it, ended by a space, quote or ; , ) } as in
// @apply and cva(…).
const CLASS = new RegExp(
  `(?:^|[\\s"'\`:])!?font-(${Object.keys(NAMED_CLASSES).join("|")}|\\[(\\d{3})\\])!?(?=$|[\\s"'\`;,)}])`,
  "g"
)
const INLINE =
  /(?:fontWeight|font-weight)\s*[:=]\s*\{?\s*["'`]?(\d{3}|bold|bolder|normal)\b/g
const SHORTHAND =
  /(?:^|[\s;{"'`])font:\s*(?:(?:italic|oblique|normal|small-caps)\s+)*(\d{3}|bold)\b/g
const LABEL = /\bweight=(?:\{\s*["'`]?(\d{3})["'`]?\s*\}|["'](\d{3})["'])/g

/** The weights a class string asks for: `font-<name>` and `font-[NNN]`, after any variant. */
export const weightsInClasses = (classes: string): number[] =>
  [...(" " + classes).matchAll(CLASS)].map(([, name, arbitrary]) =>
    arbitrary ? Number(arbitrary) : NAMED_CLASSES[name]
  )

/** The weight an inline style or SVG attribute asks for, if any. */
export const weightOfStyle = (value: string | null | undefined) => {
  if (!value) {
    return undefined
  }
  const named = NAMED_CSS[value.trim()]
  return named ?? (/^\d{3}$/.test(value.trim()) ? Number(value) : undefined)
}

export type AskedWeight = { line: number; weight: number; text: string }

/**
 * Every weight a source file asks for, by line: classes (`font-semibold`,
 * `font-[600]`), inline `fontWeight` (a style or an SVG attribute), CSS
 * `font-weight` and the `font` shorthand, and the empty-state drawings' `<Label weight={…}>`.
 */
export const weightsInSource = (source: string): AskedWeight[] =>
  source.split("\n").flatMap((text, index) => {
    const weights = [
      ...weightsInClasses(text),
      ...[...text.matchAll(INLINE)].map(([, value]) => weightOfStyle(value)!),
      ...[...text.matchAll(SHORTHAND)].map(([, value]) => weightOfStyle(value)!),
      ...[...text.matchAll(LABEL)].map(([, braced, quoted]) =>
        Number(braced ?? quoted)
      ),
    ]
    return weights.map((weight) => ({
      line: index + 1,
      weight,
      text: text.trim(),
    }))
  })

/** The weights an element asks for: its classes, its inline style and its SVG attribute. */
export const weightsOfElement = (element: Element): number[] => [
  ...weightsInClasses(element.getAttribute("class") ?? ""),
  ...[
    weightOfStyle((element as HTMLElement).style?.fontWeight),
    weightOfStyle(element.getAttribute("font-weight")),
  ].filter((weight): weight is number => weight !== undefined),
]
