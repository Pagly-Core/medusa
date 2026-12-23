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
  "relative flex h-[46px] w-full items-center gap-x-3 overflow-hidden rounded-xl px-3.5 text-[#C3C7D6] outline-none [transition:color_.15s,background-color_.15s,box-shadow_.15s,padding_.5s_ease-in-out] focus-visible:shadow-borders-focus motion-reduce:transition-none lg:h-[30px] lg:gap-x-2.5 lg:rounded-md lg:px-2.5 lg:text-white/90 group-data-[desktop-sidebar=rail]/sidebar:px-2"

/**
 * Pagly: the desktop sidebar's three states, on the element that holds it.
 * Collapsed, the main sidebar is a rail of icons (Figma 9527-1357): the same
 * elements, which read their container's state from here, so all of it moves
 * together over the prototype's half second. The phone's sheet has no such
 * container and is always whole.
 *
 * Each width is 4px more than what stands in it, lent by the negative margin,
 * so the clip that hides what no longer fits leaves room for a focus ring.
 */
export const SHELL_SIDEBAR_STATES = {
  open: "w-[212px] -me-1 ps-2 pe-1",
  rail: "w-[50px] -me-1 ps-3 pe-2",
  hidden: "invisible w-0 ps-0 pe-0",
} as const

/** Pagly: a name or a mark that the rail leaves out. It still names its row. */
export const SHELL_RAIL_FADES =
  "transition-opacity delay-150 duration-300 ease-in-out motion-reduce:transition-none group-data-[desktop-sidebar=rail]/sidebar:opacity-0 group-data-[desktop-sidebar=rail]/sidebar:delay-0 group-data-[desktop-sidebar=rail]/sidebar:duration-200"

/** Pagly: a control or a part that the rail leaves out, for the keyboard too. */
export const SHELL_RAIL_LEAVES =
  "transition-opacity duration-300 ease-in-out motion-reduce:transition-none group-data-[desktop-sidebar=rail]/sidebar:invisible group-data-[desktop-sidebar=rail]/sidebar:opacity-0 group-data-[desktop-sidebar=rail]/sidebar:transition-[opacity,visibility] group-data-[desktop-sidebar=rail]/sidebar:duration-200 group-data-[desktop-sidebar=rail]/sidebar:motion-reduce:transition-none"

/** Pagly: what only the rail shows: the dots and the lines between groups. */
export const SHELL_RAIL_APPEARS =
  "opacity-0 transition-opacity duration-300 ease-in-out motion-reduce:transition-none group-data-[desktop-sidebar=rail]/sidebar:opacity-100 group-data-[desktop-sidebar=rail]/sidebar:delay-150"

/** Pagly: what arrives once it is read, in the room that waited for it. */
export const SHELL_ARRIVES =
  "animate-in fade-in-0 duration-300 motion-reduce:animate-none"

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
