import {
  CircleHalfSolid,
  OpenRectArrowOut,
  User as UserIcon,
} from "@medusajs/icons"
import { Avatar, DropdownMenu, Text, clx } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { Skeleton } from "../../common/skeleton"

import { useState } from "react"
import { Link, useLocation } from "react-router-dom"
import { useMe } from "../../../hooks/api"
import { useSignOut } from "../../../hooks/use-sign-out"
import { useTheme } from "../../../providers/theme-provider"
import { useDocumentDirection } from "../../../hooks/use-document-direction"
import { useSidebarStatus } from "../../../lib/sidebar-status"
import { NavMore } from "../nav-icons"
import {
  SHELL_FRAME_HOVER,
  SHELL_FRAME_OPEN,
  SHELL_QUIET,
} from "../shell/frame"

export const UserMenu = () => {
  const { t } = useTranslation()
  const location = useLocation()
  const direction = useDocumentDirection()

  const [openMenu, setOpenMenu] = useState(false)

  return (
    <div>
      <DropdownMenu dir={direction} open={openMenu} onOpenChange={setOpenMenu}>
        <UserBadge />
        <DropdownMenu.Content className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-[220px]">
          <UserItem />
          <DropdownMenu.Separator />
          <DropdownMenu.Item asChild>
            <Link to="/settings/profile" state={{ from: location.pathname }}>
              <UserIcon className="text-ui-fg-subtle me-2" />
              {t("app.menus.user.profileSettings")}
            </Link>
          </DropdownMenu.Item>
          {/* Pagly: no Documentation or Changelog items; they linked to upstream's site. */}
          <DropdownMenu.Separator />
          <ThemeToggle />
          <DropdownMenu.Separator />
          <Logout />
        </DropdownMenu.Content>
      </DropdownMenu>
    </div>
  )
}

const UserBadge = () => {
  const { user, isPending, isError, error } = useMe()

  const { credits } = useSidebarStatus()

  const email = user?.email
  const initial = email ? email[0].toUpperCase() : null

  if (isPending) {
    return (
      <div className={USER_ROW}>
        <Skeleton className="size-[34px] flex-none rounded-full lg:size-[26px]" />
        <Skeleton className="h-[9px] w-[70px]" />
      </div>
    )
  }

  if (isError) {
    throw error
  }

  // Pagly: the user's initial and email, and the store's credits under it.
  return (
    <DropdownMenu.Trigger
      disabled={!user}
      className={clx(
        USER_ROW,
        "cursor-pointer",
        SHELL_FRAME_HOVER,
        SHELL_FRAME_OPEN,
        "focus-visible:shadow-borders-focus"
      )}
    >
      {initial ? (
        <span
          aria-hidden="true"
          className="flex size-[34px] flex-none items-center justify-center rounded-full bg-[#E6E8FB] text-sm font-medium text-[#17208B]/90 lg:size-[26px] lg:bg-[#ACB1F1] lg:text-xs"
        >
          {initial}
        </span>
      ) : (
        <Skeleton className="size-[34px] flex-none rounded-full lg:size-[26px]" />
      )}
      <span className="flex min-w-0 flex-1 flex-col text-start">
        {email ? (
          <span className="truncate text-sm font-medium leading-5 text-white lg:text-[11px] lg:leading-4">
            {email}
          </span>
        ) : (
          <Skeleton className="h-[9px] w-[70px]" />
        )}
        {credits && (
          <span
            data-user-credits=""
            className={clx(
              "flex items-center gap-x-1.5 text-xs leading-[17px] lg:gap-x-1 lg:text-[9px] lg:leading-[14px] lg:text-white/60",
              SHELL_QUIET
            )}
          >
            {credits.icon && (
              <img src={credits.icon} alt="" className="size-2.5 flex-none" />
            )}
            <span className="truncate">{credits.label}</span>
          </span>
        )}
      </span>
      <span className={clx("flex-none lg:text-white/80", SHELL_QUIET)}>
        <NavMore />
      </span>
    </DropdownMenu.Trigger>
  )
}

// Pagly: 48px on a phone and 38px on desktop, its avatar a little out of line
// with the rows' icons, as in the design.
const USER_ROW =
  "mt-1 flex h-12 w-full items-center gap-x-2.5 rounded-xl px-2.5 outline-none lg:mt-2.5 lg:h-[38px] lg:rounded-md lg:px-2"

const ThemeToggle = () => {
  const { t } = useTranslation()
  const { theme, setTheme } = useTheme()

  return (
    <DropdownMenu.SubMenu>
      <DropdownMenu.SubMenuTrigger
        dir="ltr"
        className="rounded-md rtl:rotate-180"
      >
        <CircleHalfSolid className="text-ui-fg-subtle me-2" />
        <span className="rtl:rotate-180">
          {t("app.menus.user.theme.label")}
        </span>
      </DropdownMenu.SubMenuTrigger>
      <DropdownMenu.SubMenuContent>
        <DropdownMenu.RadioGroup value={theme}>
          <DropdownMenu.RadioItem
            value="system"
            onClick={(e) => {
              e.preventDefault()
              setTheme("system")
            }}
          >
            {t("app.menus.user.theme.system")}
          </DropdownMenu.RadioItem>
          <DropdownMenu.RadioItem
            value="light"
            onClick={(e) => {
              e.preventDefault()
              setTheme("light")
            }}
          >
            {t("app.menus.user.theme.light")}
          </DropdownMenu.RadioItem>
          <DropdownMenu.RadioItem
            value="dark"
            onClick={(e) => {
              e.preventDefault()
              setTheme("dark")
            }}
          >
            {t("app.menus.user.theme.dark")}
          </DropdownMenu.RadioItem>
        </DropdownMenu.RadioGroup>
      </DropdownMenu.SubMenuContent>
    </DropdownMenu.SubMenu>
  )
}

const Logout = () => {
  const { t } = useTranslation()
  const handleLogout = useSignOut()

  return (
    <DropdownMenu.Item onClick={handleLogout}>
      <div className="flex items-center gap-x-2">
        <OpenRectArrowOut className="text-ui-fg-subtle" />
        <span>{t("app.menus.actions.logout")}</span>
      </div>
    </DropdownMenu.Item>
  )
}

const UserItem = () => {
  const { user, isPending, isError, error } = useMe()

  const loaded = !isPending && !!user

  if (!loaded) {
    return <div></div>
  }

  const name = [user.first_name, user.last_name].filter(Boolean).join(" ")
  const email = user.email
  const fallback = name ? name[0].toUpperCase() : email[0].toUpperCase()
  const avatar = user.avatar_url

  if (isError) {
    throw error
  }

  return (
    <div className="flex items-center gap-x-3 overflow-hidden px-2 py-1">
      <Avatar
        size="small"
        variant="rounded"
        src={avatar || undefined}
        fallback={fallback}
      />
      <div className="block w-full min-w-0 max-w-[187px] overflow-hidden whitespace-nowrap">
        <Text
          size="small"
          weight="plus"
          leading="compact"
          className="overflow-hidden text-ellipsis whitespace-nowrap"
        >
          {name || email}
        </Text>
        {!!name && (
          <Text
            size="xsmall"
            leading="compact"
            className="text-ui-fg-subtle overflow-hidden text-ellipsis whitespace-nowrap"
          >
            {email}
          </Text>
        )}
      </div>
    </div>
  )
}
