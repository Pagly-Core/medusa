import { clx } from "@medusajs/ui"
import { Transition, motion } from "motion/react"

import { PAGLY_BLUE, PAGLY_LOGOTYPE } from "../pagly-brand"

type LogoBoxProps = {
  className?: string
  /** A check beside the logo, once the screen's step is done. */
  checked?: boolean
  containerTransition?: Transition
  pathTransition?: Transition
}

/**
 * Pagly: the logotype, in its blue, at the top of the screens before the
 * admin (log in, password reset, invite, the two-step code).
 */
export const LogoBox = ({
  className,
  checked,
  containerTransition = {
    duration: 0.8,
    delay: 0.5,
    ease: [0, 0.71, 0.2, 1.01],
  },
  pathTransition = {
    duration: 0.8,
    delay: 0.6,
    ease: [0.1, 0.8, 0.2, 1.01],
  },
}: LogoBoxProps) => {
  return (
    <span
      role="img"
      aria-label="Pagly"
      className={clx("relative inline-flex", className)}
    >
      <svg
        viewBox={PAGLY_LOGOTYPE.viewBox}
        aria-hidden="true"
        focusable="false"
        className="h-12 w-24"
      >
        <path d={PAGLY_LOGOTYPE.d} fill={PAGLY_BLUE} />
      </svg>
      {checked && (
        <motion.span
          data-logo-check=""
          className="absolute -right-4 -top-1 flex size-5 items-center justify-center rounded-full border-[0.5px] border-[rgba(3,7,18,0.2)] bg-[#3B82F6] bg-gradient-to-b from-white/0 to-white/20 shadow-[0px_1px_2px_0px_rgba(3,7,18,0.12),0px_1px_2px_0px_rgba(255,255,255,0.10)_inset,0px_-1px_5px_0px_rgba(255,255,255,0.10)_inset,0px_0px_0px_0px_rgba(3,7,18,0.06)_inset]"
          initial={{ opacity: 0, scale: 0.5 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={containerTransition}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <motion.path
              d="M5.8335 10.4167L9.16683 13.75L14.1668 6.25"
              stroke="white"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={pathTransition}
            />
          </svg>
        </motion.span>
      )}
    </span>
  )
}
