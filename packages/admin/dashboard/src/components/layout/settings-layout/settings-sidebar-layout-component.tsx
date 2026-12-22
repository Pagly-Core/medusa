import { MinusMini, PlusMini } from "@medusajs/icons"
import { clx, IconButton } from "@medusajs/ui"
import { Collapsible as RadixCollapsible } from "radix-ui"
import { Fragment, ReactNode, useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { useLocation } from "react-router-dom"

import { LayoutComponentProps } from "../../layout-composer/types"
import { SHELL_HEADING } from "../shell/frame"
import { getActivePaths, isUnder } from "../section-tabs/tab-groups"
import {
  EXTENSIONS_SECTION_ID,
  SETTINGS_NAV_GROUPS,
} from "./settings-nav-groups"

function hasContent(node: ReactNode): boolean {
  return Array.isArray(node) ? node.length > 0 : Boolean(node)
}

const CollapsibleGroup = ({
  label,
  defaultOpen,
  forceOpen,
  children,
}: {
  label: string
  defaultOpen: boolean
  /** Opens the group, e.g. when one of its pages becomes the current one. */
  forceOpen: boolean
  children: ReactNode
}) => {
  const [open, setOpen] = useState(defaultOpen || forceOpen)

  useEffect(() => {
    if (forceOpen) {
      setOpen(true)
    }
  }, [forceOpen])

  const Icon = open ? MinusMini : PlusMini

  // Pagly: headed like the main sidebar's groups; with no line between them,
  // their spacing and labels set them apart.
  return (
    <RadixCollapsible.Root open={open} onOpenChange={setOpen}>
      <div className="flex items-center justify-between gap-x-2 px-3 pb-[5px] pt-[15px] lg:px-2.5 lg:pb-1 lg:pt-3">
        <span className={clx("min-w-0 truncate", SHELL_HEADING)}>{label}</span>
        <RadixCollapsible.Trigger asChild>
          <IconButton
            size="2xsmall"
            variant="transparent"
            className="-my-0.5 flex-none"
            aria-label={label}
          >
            <Icon className="text-ui-fg-muted" />
          </IconButton>
        </RadixCollapsible.Trigger>
      </div>
      <RadixCollapsible.Content>
        <div className="flex flex-col">{children}</div>
      </RadixCollapsible.Content>
    </RadixCollapsible.Root>
  )
}

/**
 * Pagly: the settings sidebar's groups, in `SETTINGS_NAV_GROUPS` order, then
 * Extensions. A folded group opens by itself while one of its pages is open.
 */
export const SettingsSidebarLayoutComponent = ({
  sections,
  className,
}: LayoutComponentProps) => {
  const { t } = useTranslation()
  const { pathname } = useLocation()

  const groups = [
    ...SETTINGS_NAV_GROUPS.map((group) => ({
      id: group.id as string,
      label: t(group.label as any),
      collapsed: !!group.collapsed,
      holdsCurrentPage: group.items.some((item) =>
        getActivePaths(item.to).some((to) => isUnder(pathname, to))
      ),
    })),
    {
      id: EXTENSIONS_SECTION_ID,
      label: t("app.nav.common.extensions"),
      collapsed: false,
      holdsCurrentPage: false,
    },
  ].filter((group) => hasContent(sections[group.id]))

  return (
    <div className={clx("flex flex-1 flex-col", className)}>
      {groups.map((group) => (
        <Fragment key={group.id}>
          {/* Pagly: groups are set apart by space and their labels, not dashed lines. */}
          <CollapsibleGroup
            label={group.label}
            defaultOpen={!group.collapsed}
            forceOpen={group.holdsCurrentPage}
          >
            {sections[group.id]}
          </CollapsibleGroup>
        </Fragment>
      ))}
    </div>
  )
}
