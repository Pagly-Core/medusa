import { PAGLY_TILE } from "../pagly-brand"

type PaglyLogoProps = {
  /**
   * Hidden from assistive tech, for a logo beside a name that already says
   * what the control is (the store switcher).
   */
  decorative?: boolean
}

/**
 * Pagly: the navy mark on its lime tile (Companion App, Figma 9501-1717),
 * where the store's initial used to be. Round on a phone, as there.
 */
export const PaglyLogo = ({ decorative = false }: PaglyLogoProps) => {
  return (
    <span
      data-pagly-logo=""
      {...(decorative
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": "Pagly" })}
      className="block size-[38px] flex-none overflow-hidden rounded-full lg:size-[30px] lg:rounded-md"
    >
      <svg
        viewBox={PAGLY_TILE.viewBox}
        aria-hidden="true"
        focusable="false"
        className="block size-full"
      >
        <rect width="30" height="30" fill={PAGLY_TILE.pear} />
        <path d={PAGLY_TILE.d} fill={PAGLY_TILE.navy} />
      </svg>
    </span>
  )
}
