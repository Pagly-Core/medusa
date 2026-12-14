import { clx } from "@medusajs/ui"

import { PAGLY_BLUE, PAGLY_ISOTYPE } from "../pagly-brand"

type PaglyLogoProps = {
  /** "base" for the sidebar's store row, "small" for the store menu. */
  size?: "base" | "small"
  /**
   * Hidden from assistive tech, for a logo beside a name that already says
   * what the control is (the store switcher).
   */
  decorative?: boolean
}

/**
 * Pagly: the isotype, in its blue and with no tile around it, where the
 * store's initial used to be.
 */
export const PaglyLogo = ({
  size = "base",
  decorative = false,
}: PaglyLogoProps) => {
  return (
    <span
      data-pagly-logo=""
      {...(decorative
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": "Pagly" })}
      className={clx(
        "flex flex-none items-center justify-center",
        size === "base" ? "size-9" : "size-7"
      )}
    >
      <svg
        viewBox={PAGLY_ISOTYPE.viewBox}
        aria-hidden="true"
        focusable="false"
        className={size === "base" ? "size-8" : "size-6"}
      >
        <path d={PAGLY_ISOTYPE.d} fill={PAGLY_BLUE} />
      </svg>
    </span>
  )
}
