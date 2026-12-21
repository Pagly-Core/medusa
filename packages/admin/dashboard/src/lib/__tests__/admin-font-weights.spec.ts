import { readdirSync, readFileSync, statSync } from "fs"
import path from "path"
import { describe, expect, it } from "vitest"

import {
  SHIPPED_FONT_WEIGHTS,
  weightsInClasses,
  weightsInSource,
} from "./font-weights"

/**
 * Pagly: the admin draws Medusa's own font everywhere (user, 2026-12-21:
 * "Can you keep the default medusa font everywhere instead of this new
 * font?"). The dashboard ships Inter only at 400 and 500, so a heavier weight
 * anywhere in the admin is a faked bold that reads as another font. Every
 * file under src/ may ask only for a shipped weight, except the few below,
 * each with its reason. The plugin's admin has the same spec.
 */

const SRC = path.resolve(__dirname, "../..")

/** Files that may ask for a heavier weight, and why. */
const ALLOWED: Record<string, string> = {
  "components/common/rich-text-view/rich-text-view.tsx":
    "rich text: the merchant's own bold, as they wrote it",
}

const filesIn = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) {
      return name === "__tests__" || name === "node_modules" ? [] : filesIn(full)
    }
    return /\.(tsx?|css)$/.test(name) && !/\.(spec|test)\.tsx?$/.test(name)
      ? [full]
      : []
  })

const relative = (file: string) => path.relative(SRC, file).split(path.sep).join("/")

const heavy = (file: string) =>
  weightsInSource(readFileSync(file, "utf8")).filter(
    ({ weight }) => !SHIPPED_FONT_WEIGHTS.includes(weight)
  )

describe("font weights", () => {
  it("reads every way a weight is asked for", () => {
    expect(weightsInClasses("text-base font-semibold sm:font-bold")).toEqual([600, 700])
    expect(weightsInClasses("[&_h2]:font-semibold font-[650] font-medium")).toEqual([600, 650, 500])
    expect(weightsInClasses("font-sans font-mono fontsize-12")).toEqual([])
    expect(
      weightsInSource(
        [
          'style={{ fontSize: 13, fontWeight: 600 }}',
          'fontWeight={700}',
          '<Label x={1} y={2} weight={700}>',
          'style={{ fontWeight: "bold" }}',
          "font-weight: 600;",
          '<Text weight="plus">',
          "fontWeight={weight}",
        ].join("\n")
      ).map(({ line, weight }) => [line, weight])
    ).toEqual([
      [1, 600],
      [2, 700],
      [3, 700],
      [4, 700],
      [5, 600],
    ])
  })

  it("asks for no weight the dashboard has no Inter face for, outside the allowed files", () => {
    const faked = filesIn(SRC)
      .filter((file) => !(relative(file) in ALLOWED))
      .flatMap((file) =>
        heavy(file).map(({ line, weight, text }) => `${relative(file)}:${line} ${weight} ${text}`)
      )
    expect(faked).toEqual([])
  })

  it("keeps no file on the allowed list that no longer needs it", () => {
    const stale = Object.keys(ALLOWED).filter((file) => {
      const full = path.join(SRC, file)
      try {
        return heavy(full).length === 0
      } catch {
        return true
      }
    })
    expect(stale).toEqual([])
  })
})
