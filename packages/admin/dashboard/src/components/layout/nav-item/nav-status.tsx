import { clx } from "@medusajs/ui"

import type { NavStatus } from "../../../lib/sidebar-status"

/** A count past this reads "99+", so the badge stays a badge. */
const MOST = 99

const COUNT_TONES = {
  urgent: "bg-[#5371E9] text-white",
  quiet: "bg-white/[0.12] text-[#C3C7D6] lg:bg-white/15 lg:text-white/80",
} as const

/**
 * Pagly: what stands at the end of a sidebar row: how many things wait on its
 * page, or who works there. On the current page's blue pill a blue count
 * would be lost, so any count there takes a pale fill.
 */
export const NavStatusMark = ({
  status,
  isActive = false,
}: {
  status?: NavStatus
  isActive?: boolean
}) => {
  const { count, faces } = status ?? {}

  return (
    <>
      {!!faces?.photos.length && (
        <span
          aria-hidden="true"
          className="flex flex-none items-center [&>*+*]:-ms-[7px] lg:[&>*+*]:-ms-[5px]"
        >
          {faces.photos.map(({ src, background }) => (
            <span
              key={src}
              data-nav-face=""
              style={{ background }}
              className={clx(FACE, "relative overflow-hidden")}
            >
              {/* The portrait is a bust: closer in, a disc this small shows a face. */}
              <img
                src={src}
                alt=""
                className="absolute -start-[12%] -top-[2%] size-[124%] max-w-none object-cover"
              />
            </span>
          ))}
          {faces.more > 0 && (
            <span
              data-nav-more=""
              className={clx(
                FACE,
                "relative bg-[#2A3150] text-[10px] font-medium leading-none text-white lg:bg-[#36465A] lg:text-[8px]"
              )}
            >
              +{faces.more}
            </span>
          )}
        </span>
      )}
      {!!count && count.value > 0 && (
        <>
          <span
            data-nav-count=""
            aria-hidden="true"
            className={clx(
              "flex h-5 min-w-[22px] flex-none items-center justify-center rounded-full px-1.5 text-[11.5px] font-medium leading-none lg:h-[13px] lg:min-w-[13px] lg:px-[3px] lg:text-[8px]",
              isActive ? "bg-white/25 text-white" : COUNT_TONES[count.tone]
            )}
          >
            {count.value > MOST ? `${MOST}+` : count.value}
          </span>
          <span className="sr-only">{count.label}</span>
        </>
      )}
    </>
  )
}

// A ring in the frame's own colour cuts each face out of the one before it.
const FACE =
  "flex size-[22px] flex-none items-center justify-center rounded-full ring-[1.5px] ring-[#151A2E] lg:size-[18px] lg:ring-[1.2px] lg:ring-[#132439]"

/** Pagly: the green dot after a row's name, for a store open to visitors. */
export const NavLiveMark = ({ label }: { label: string }) => (
  <>
    <span
      data-nav-live=""
      aria-hidden="true"
      className="flex size-[9px] flex-none items-center justify-center rounded-full bg-[#10B981]/10"
    >
      <span className="size-[5px] rounded-full bg-[#10B981]" />
    </span>
    <span className="sr-only">{label}</span>
  </>
)
