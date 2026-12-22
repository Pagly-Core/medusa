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
        viewBox="0 0 30 30"
        aria-hidden="true"
        focusable="false"
        className="block size-full"
      >
        <rect width="30" height="30" fill="#D1E34A" />
        <path
          d="M22.4766 15.5958C22.1736 19.4604 18.9396 22.4994 14.9994 22.5C13.1712 22.506 11.3598 21.8118 10.0002 20.5908V31.1468C9.1266 30.8378 8.2902 31.4508 7.5 30.993V15C7.5 12.924 8.3424 11.0484 9.7008 9.693C11.0592 8.3364 12.9348 7.4994 15 7.5C18.6264 7.5 21.6498 10.0746 22.347 13.4952C22.4298 13.9014 22.3308 14.3244 22.0872 14.6592C21.3252 15.708 20.5992 16.659 19.809 17.4354C19.6476 17.5938 19.3914 17.4042 19.491 17.2014C19.8174 16.5372 20.0004 15.7902 20.0004 14.9994C20.0004 12.1722 17.6526 9.8922 14.8008 10.0032C12.0504 10.1028 9.861 12.4998 10.0062 15.2484C10.134 17.8968 12.3264 19.9986 15 19.9998C18.348 19.9998 20.2308 18.0012 22.116 15.4644C22.2348 15.3042 22.4922 15.3972 22.4766 15.5958Z"
          fill="#132439"
        />
      </svg>
    </span>
  )
}
