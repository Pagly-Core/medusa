/**
 * Pagly: the navy the desktop sidebars sit on, around the page's sheet, in
 * both themes (Companion App, Figma 9501-1717).
 */
export const SHELL_FRAME_BG = "bg-[#132439]"

/** Pagly: the phone's sidebar sheet, a darker navy (Figma 9519-3743). */
export const SHELL_PHONE_BG = "bg-[#151A2E]"

/**
 * Pagly: what stands on the frame reads the design system's light-on-dark
 * tokens whatever the theme. Menus opened from it portal to the body, so they
 * keep the theme's own.
 */
export const SHELL_FRAME_TOKENS = "dark"

/** Pagly: the hover and open fills of a row on the frame, one step lighter. */
export const SHELL_FRAME_HOVER = "hover:bg-white/[0.08]"
export const SHELL_FRAME_OPEN = "data-[state=open]:bg-white/[0.08]"

/**
 * Pagly: a row on the frame, the phone's size first and the desktop's from
 * `lg`: 46px with 12px corners, and 30px with 6px.
 */
export const SHELL_ROW =
  "transition-fg flex h-[46px] w-full items-center gap-x-3 rounded-xl px-3.5 text-[#C3C7D6] outline-none focus-visible:shadow-borders-focus lg:h-[30px] lg:gap-x-2.5 lg:rounded-md lg:px-2.5 lg:text-white/90"

/** Pagly: a row's name, in the admin's own font. */
export const SHELL_ROW_TEXT =
  "min-w-0 truncate text-start text-[15.5px] font-medium leading-5 lg:text-xs lg:leading-[18px]"

/** Pagly: a row's icon, in the colour of what is not the current page. */
export const SHELL_ROW_ICON =
  "flex size-4 flex-none items-center justify-center text-[#8F95AD] lg:size-3.5 lg:text-white/60 [&_svg]:size-full"

/** Pagly: the small print on the frame: the shortcut, the credits, the marks. */
export const SHELL_QUIET = "text-[#8288A0]"

/** Pagly: a group's heading on the frame. */
export const SHELL_HEADING =
  "text-[11.5px] font-medium uppercase leading-4 tracking-[0.05em] text-[#6B7190] lg:text-[10px] lg:text-white/50"

/**
 * Pagly: the part of a sidebar that scrolls, between what stays put above and
 * under it. It fades out at its foot, over room of its own, so a list cut off
 * there reads as going on. A row the keyboard reaches stops above the fade,
 * and its focus ring has room at the sides.
 */
export const SHELL_SCROLL =
  "min-h-0 flex-1 overflow-y-auto pb-6 scroll-pb-6 px-3 lg:-mx-1 lg:px-1 [mask-image:linear-gradient(to_bottom,#000_calc(100%-24px),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
