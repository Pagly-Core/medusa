import { useTranslation } from "react-i18next"

import { INavItem } from "../../components/layout/nav-item"
import { usePlatformPages } from "../../hooks/api/tenants"
import { useSignOut } from "../../hooks/use-sign-out"
import { useHiddenNav } from "../../lib/hidden-nav"
import {
  getSearchEntityShortcuts,
  resolveSearchEntityShortcutLabel,
} from "../../lib/search/search-entities"
import { useExtension } from "../extension-provider"
import { Shortcut } from "./types"

type MenuPage = { item: INavItem; parent?: INavItem }

// Every page of a menu, children with their parent. An entry the plugin hides
// goes with its children, as in the sidebars.
const flattenMenu = (
  items: INavItem[],
  hidden: ReadonlySet<string>,
  parent?: INavItem
): MenuPage[] =>
  items
    .filter((item) => !hidden.has(item.to))
    .flatMap((item) => [
      { item, parent },
      ...flattenMenu((item.items ?? []) as INavItem[], hidden, item),
    ])

export const useGlobalShortcuts = () => {
  const { t, i18n } = useTranslation()
  const handleLogout = useSignOut()
  const { getMenu } = useExtension()
  const hidden = useHiddenNav()
  // Pagly: Workflows is the platform's (Pagly-Core/pagly-app#252).
  const platformPages = usePlatformPages()

  const menuLabel = (item: INavItem): string =>
    item.translationNs
      ? (i18n.t as any)(item.label, { ns: item.translationNs })
      : item.label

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
    ...(platformPages.workflows
      ? [
          {
            keys: {
              Mac: ["G", ",", "W"],
            },
            label: t("app.keyboardShortcuts.settings.goToWorkflows"),
            type: "settingShortcut",
            to: "/settings/workflows",
          } satisfies Shortcut,
        ]
      : []),
    {
      keys: {
        Mac: ["G", ",", "M"],
      },
      label: t("app.keyboardShortcuts.settings.goToProfile"),
      type: "settingShortcut",
      to: "/settings/profile",
    },
    // Pagly: every page a plugin adds to the sidebars (gift cards, finances,
    // payments...), labelled as the sidebar labels it; a child page also
    // names its parent ("Tienda online › Preferencias").
    ...flattenMenu(
      [...getMenu("coreExtensions"), ...getMenu("settingsExtensions")],
      hidden
    ).map(
      ({ item, parent }): Shortcut => ({
        keys: {},
        label: parent
          ? `${menuLabel(parent)} \u203a ${menuLabel(item)}`
          : menuLabel(item),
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

  // A plugin page that is also a registry or shell destination shows once,
  // as the registry's entry: those come first.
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
