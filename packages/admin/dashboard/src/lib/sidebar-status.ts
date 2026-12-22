/**
 * Pagly: where @pagly/storefront registers the hook that says what stands at
 * the end of the sidebar's rows and under the user's email, on globalThis, as
 * it registers its hidden entries. The plugin knows what waits in the store,
 * who works in it and its credits; core only draws them.
 */
export const SIDEBAR_STATUS_HOOK_KEY = "__paglyUseSidebarStatus"

export type NavStatus = {
  /**
   * How many things wait on this page, and what they are for assistive tech.
   * "urgent" wears the brand's blue, "quiet" a grey.
   */
  count?: { value: number; tone: "urgent" | "quiet"; label: string }
  /**
   * Who works on this page: the first few, as square portraits of head and
   * shoulders on their own colour, and how many more.
   */
  faces?: { photos: { src: string; background: string }[]; more: number }
}

export type SidebarStatus = {
  /** By the entry's route. */
  nav?: Record<string, NavStatus>
  /** The store's credits, as the merchant reads them, with their icon. */
  credits?: { label: string; icon?: string }
}

type UseSidebarStatus = () => SidebarStatus | undefined

const NONE: SidebarStatus = {}

/**
 * Pagly: nothing without a registered hook. The plugin registers it as its
 * admin loads, before the dashboard renders, so every render calls the same
 * hook.
 */
export const useSidebarStatus = (): SidebarStatus => {
  const registered = (globalThis as Record<string, unknown>)[
    SIDEBAR_STATUS_HOOK_KEY
  ] as UseSidebarStatus | undefined

  return registered?.() ?? NONE
}
