import { useTranslation } from "react-i18next"

import { INavItem } from "../../components/layout/nav-item"
import { useSignOut } from "../../hooks/use-sign-out"
import {
  getSearchEntityShortcuts,
  resolveSearchEntityShortcutLabel,
} from "../../lib/search/search-entities"
import { useExtension } from "../extension-provider"
import { Shortcut } from "./types"

const flattenMenu = (items: INavItem[]): INavItem[] =>
  items.flatMap((item) => [
    item,
    ...flattenMenu((item.items ?? []) as INavItem[]),
  ])

export const useGlobalShortcuts = () => {
  const { t, i18n } = useTranslation()
  const handleLogout = useSignOut()
  const { getMenu } = useExtension()

  const globalShortcuts: Shortcut[] = [
    // "Jump to" entries come from the search entity registry, so apps and
    // plugins customize them through their `search-entities.tsx` definitions.
    ...getSearchEntityShortcuts().map(
      ({ entity, shortcut }): Shortcut => ({
        keys: shortcut.keys,
        label: resolveSearchEntityShortcutLabel(entity, t),
        type: shortcut.type ?? "pageShortcut",
        to: shortcut.to,
      })
    ),
    // The admin shell's own destinations, which belong to no entity.
    {
      keys: {
        Mac: ["G", ","],
      },
      label: t("app.keyboardShortcuts.settings.goToSettings"),
      type: "settingShortcut",
      to: "/settings",
    },
    {
      keys: {
        Mac: ["G", ",", "S"],
      },
      label: t("app.keyboardShortcuts.settings.goToStore"),
      type: "settingShortcut",
      to: "/settings/store",
    },
    {
      keys: {
        Mac: ["G", ",", "W"],
      },
      label: t("app.keyboardShortcuts.settings.goToWorkflows"),
      type: "settingShortcut",
      to: "/settings/workflows",
    },
    {
      keys: {
        Mac: ["G", ",", "M"],
      },
      label: t("app.keyboardShortcuts.settings.goToProfile"),
      type: "settingShortcut",
      to: "/settings/profile",
    },
    // Pagly: every page a plugin adds to the sidebars (gift cards, finances,
    // payments...), labelled as the sidebar labels it.
    ...flattenMenu([
      ...getMenu("coreExtensions"),
      ...getMenu("settingsExtensions"),
    ]).map(
      (item): Shortcut => ({
        keys: {},
        label: item.translationNs
          ? (i18n.t as any)(item.label, { ns: item.translationNs })
          : item.label,
        type: item.to.startsWith("/settings")
          ? "settingShortcut"
          : "pageShortcut",
        to: item.to,
      })
    ),
    // Commands that need app hooks stay built in.
    {
      keys: {
        Mac: ["B", "Y", "E"],
      },
      label: t("actions.logout"),
      type: "commandShortcut",
      callback: () => handleLogout(),
    },
  ]

  // A plugin page that is also a registry or shell destination shows once.
  const seen = new Set<string>()
  return globalShortcuts.filter((shortcut) => {
    if (!shortcut.to) {
      return true
    }
    if (seen.has(shortcut.to)) {
      return false
    }
    seen.add(shortcut.to)
    return true
  })
}
