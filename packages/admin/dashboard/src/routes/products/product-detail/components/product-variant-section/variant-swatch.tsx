import { clx } from "@medusajs/ui"

import { swatchHex } from "../../../../../lib/colour-swatches"

/** A square of the value's colour; a group of several colours shows them all, diagonally. */
export const Swatch = ({
  colours,
  size = "small",
}: {
  colours: string[]
  size?: "small" | "large"
}) => {
  const hexes = colours.map(swatchHex).filter((h): h is string => !!h)
  if (!hexes.length) return null
  const background =
    hexes.length === 1
      ? hexes[0]
      : `linear-gradient(135deg, ${hexes
          .map((h, i) => `${h} ${(i / (hexes.length - 1)) * 100}%`)
          .join(", ")})`
  return (
    <span
      aria-hidden
      className={clx(
        "shrink-0 border border-black/10",
        size === "small" ? "size-2 rounded-[2px]" : "size-[18px] rounded"
      )}
      style={{ background }}
    />
  )
}
