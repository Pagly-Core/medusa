import { readdirSync, readFileSync, statSync } from "fs"
import path from "path"
import { describe, expect, it } from "vitest"

import { TAB_GROUPS } from "../../section-tabs/tab-groups"

/**
 * Pagly: every full page of the admin draws its title with PageHeader (user,
 * 2026-12-20: "We need to homogenise the headers in the admin … a universal
 * header with optional tabs"), and nothing else on a page is a page title:
 * card titles are h2, smaller than the page's name (user, the same day:
 * "A · Smaller than the page name"). Drawers and focus modals keep their own
 * titles. The plugin's pages have the same spec
 * (`@pagly/storefront` admin, components/common/__tests__).
 */

const SRC = path.resolve(__dirname, "../../../..")
const ROUTES = path.join(SRC, "routes")

/** Every full-page route's folder under routes/, by the page it is. */
const PAGES: Record<string, string> = {
  products: "products/product-list",
  product: "products/product-detail",
  variant: "product-variants/product-variant-detail",
  productOptions: "product-options/product-option-list",
  productOption: "product-options/product-option-detail",
  productOptionValue: "product-options/product-option-value-detail",
  categories: "categories/category-list",
  category: "categories/category-detail",
  productTypes: "product-types/product-type-list",
  productType: "product-types/product-type-detail",
  productTags: "product-tags/product-tag-list",
  productTag: "product-tags/product-tag-detail",
  orders: "orders/order-list",
  order: "orders/order-detail",
  promotions: "promotions/promotion-list",
  promotion: "promotions/promotion-detail",
  campaigns: "campaigns/campaign-list",
  campaign: "campaigns/campaign-detail",
  collections: "collections/collection-list",
  collection: "collections/collection-detail",
  priceLists: "price-lists/price-list-list",
  priceList: "price-lists/price-list-detail",
  customers: "customers/customer-list",
  customer: "customers/customer-detail",
  customerGroups: "customer-groups/customer-group-list",
  customerGroup: "customer-groups/customer-group-detail",
  reservations: "reservations/reservation-list",
  reservation: "reservations/reservation-detail",
  inventory: "inventory/inventory-list",
  inventoryItem: "inventory/inventory-detail",
  profile: "profile/profile-detail",
  regions: "regions/region-list",
  region: "regions/region-detail",
  propertyLabels: "property-labels",
  store: "store/store-detail",
  user: "users/user-detail",
  roles: "roles/role-list",
  role: "roles/role-detail",
  policies: "policies/policy-list",
  policy: "policies/policy-detail",
  salesChannels: "sales-channels/sales-channel-list",
  salesChannel: "sales-channels/sales-channel-detail",
  locations: "locations/location-list",
  location: "locations/location-detail",
  shippingProfiles: "shipping-profiles/shipping-profiles-list",
  shippingProfile: "shipping-profiles/shipping-profile-detail",
  shippingOptionTypes: "shipping-option-types/shipping-option-type-list",
  shippingOptionType: "shipping-option-types/shipping-option-type-detail",
  workflows: "workflow-executions/workflow-execution-list",
  workflow: "workflow-executions/workflow-execution-detail",
  search: "search-indexes/search-index-list",
  apiKeys: "api-key-management/api-key-management-list",
  apiKey: "api-key-management/api-key-management-detail",
  taxRegions: "tax-regions/tax-region-list",
  taxRegion: "tax-regions/tax-region-detail",
  taxProvince: "tax-regions/tax-region-province-detail",
  translations: "translations/translation-list",
}

/** The header itself; the only place an h1 is written. */
const HEADER_FILES = ["components/layout/pagly-page/page-header.tsx"]

/** Overlays name themselves; their titles are not page titles. */
const OVERLAY = /\b(RouteDrawer|RouteFocusModal|FocusModal|Drawer|Prompt|Dialog)\b/

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) {
      return name === "__tests__" ? [] : sources(full)
    }
    return /\.tsx$/.test(name) ? [full] : []
  })

const rel = (file: string) => path.relative(SRC, file).split(path.sep).join("/")

const DRAWS_HEADER = /<(PageHeader|PaglyListPage)\b/

/** Every way a file writes a page title of its own: an h1, or a Heading left at its h1 default. */
const ownTitles = (text: string): string[] => {
  const found: string[] = []
  for (const match of text.matchAll(/<Heading\b([^>]*)>/g)) {
    const level = /\blevel=(?:"(h[1-6])"|\{[^}]*\})/.exec(match[1])
    if (!level || level[1] === "h1") found.push(match[0].replace(/\s+/g, " "))
  }
  for (const match of text.matchAll(/<h1\b[^>]*>/g)) found.push(match[0])
  return found
}

/** What a page puts in its header's `actions`. */
const headerActions = (text: string): string[] => {
  const found: string[] = []
  for (const match of text.matchAll(/\bactions=\{/g)) {
    let depth = 1
    let end = match.index! + match[0].length
    const start = end
    while (depth > 0 && end < text.length) {
      if (text[end] === "{") depth++
      if (text[end] === "}") depth--
      end++
    }
    found.push(text.slice(start, end - 1))
  }
  return found
}

/** A blue button, one left at its blue default, or a link to a create page. */
const handMade = (actions: string): string[] => [
  ...[...actions.matchAll(/<Button\b[^>]*>/g)]
    .map((match) => match[0].replace(/\s+/g, " "))
    .filter((tag) => !/variant="(secondary|transparent|danger)"/.test(tag)),
  ...[...actions.matchAll(/<Link\b[^>]*\bto="[^"]*\bcreate"[^>]*>/g)].map((match) =>
    match[0].replace(/\s+/g, " ")
  ),
]

describe("one page header", () => {
  it("lists folders that exist", () => {
    const missing = Object.values(PAGES).filter((dir) => {
      try {
        return !statSync(path.join(ROUTES, dir)).isDirectory()
      } catch {
        return true
      }
    })
    expect(missing).toEqual([])
  })

  it("draws PageHeader on every full page, once", () => {
    const wrong = Object.entries(PAGES).flatMap(([page, dir]) => {
      const drawing = sources(path.join(ROUTES, dir)).filter(
        (file) => !OVERLAY.test(readFileSync(file, "utf8")) && DRAWS_HEADER.test(readFileSync(file, "utf8"))
      )
      return drawing.length === 1 ? [] : [`${page}: ${drawing.length} files draw a header`]
    })
    expect(wrong).toEqual([])
  })

  it("leaves no other page title on a page: card titles are h2 or smaller", () => {
    const files = Object.values(PAGES).flatMap((dir) => sources(path.join(ROUTES, dir)))
    const wrong = [...new Set(files)]
      .filter((file) => !HEADER_FILES.includes(rel(file)))
      .flatMap((file) => {
        const text = readFileSync(file, "utf8")
        if (OVERLAY.test(text)) return []
        return ownTitles(text).map((title) => `${rel(file)}: ${title}`)
      })
    expect(wrong).toEqual([])
  })

  it("titles a card's table as an h2 unless told otherwise", () => {
    const table = readFileSync(path.join(SRC, "components/data-table/data-table.tsx"), "utf8")
    expect(table).toMatch(/headingLevel = "h2"/)
  })

  it("leaves list tables without a title of their own", () => {
    const lists = Object.values(PAGES).filter((dir) => /-list$|^property-labels$/.test(dir))
    expect(lists).toHaveLength(27)
    const wrong = lists.flatMap((dir) =>
      sources(path.join(ROUTES, dir))
        .filter((file) => /\b(heading|subHeading)=/.test(readFileSync(file, "utf8")))
        .map(rel)
    )
    expect(wrong).toEqual([])
  })

  it("keeps a list's configurable table from naming the page again", () => {
    const lists = Object.values(PAGES).filter((dir) => /-list$|^property-labels$/.test(dir))
    const wrong = lists.flatMap((dir) =>
      sources(path.join(ROUTES, dir)).flatMap((file) =>
        [...readFileSync(file, "utf8").matchAll(/<ConfigurableDataTable\b[^>]*>/g)]
          .filter((match) => !/\bhideHeading\b/.test(match[0]))
          .map(() => rel(file))
      )
    )
    expect(wrong).toEqual([])
  })

  it("keeps the line a flag-on list's table had under its name, now in the header", () => {
    // With view_configurations on, these tables drew a description under their
    // title; the title moved to PageHeader, so its subtitle carries the line.
    // Flag off, the plain tables had none, so the header shows none there.
    const LINES: Record<string, string[]> = {
      "api-key-management/api-key-management-list": [
        "apiKeyManagement.subtitle.publishable",
        "apiKeyManagement.subtitle.secret",
      ],
      "collections/collection-list": ["collections.subtitle"],
      "inventory/inventory-list": ["inventory.subtitle"],
      "locations/location-list": ["stockLocations.list.description"],
      "price-lists/price-list-list": ["priceLists.subtitle"],
      "product-options/product-option-list": ["productOptions.subtitle"],
      "product-types/product-type-list": ["productTypes.subtitle"],
      "regions/region-list": ["regions.subtitle"],
      "reservations/reservation-list": ["reservations.subtitle"],
      "sales-channels/sales-channel-list": ["salesChannels.subtitle"],
      "shipping-option-types/shipping-option-type-list": ["shippingOptionTypes.subtitle"],
      "shipping-profiles/shipping-profiles-list": ["shippingProfile.subtitle"],
    }
    const wrong = Object.entries(LINES).flatMap(([dir, keys]) => {
      const header = sources(path.join(ROUTES, dir))
        .map((file) => readFileSync(file, "utf8"))
        .find((text) => DRAWS_HEADER.test(text))
      const subtitle = header ? /\bsubtitle=\{([\s\S]*?)\}\s*\n\s*(?:[a-z]+=|\/>)/.exec(header)?.[1] ?? "" : ""
      return keys
        .filter((key) => !subtitle.includes(`"${key}"`) || !/isViewConfigEnabled/.test(subtitle))
        .map((key) => `${dir}: ${key}`)
    })
    expect(wrong).toEqual([])
  })

  // User, 2026-12-26: "I need help achieving UX/UI consistency throughout the
  // app", over a white "Crear", a blue "Crear" and a blue "+ Crear página".
  describe("the page's own button", () => {
    const headers = Object.values(PAGES)
      .flatMap((dir) => sources(path.join(ROUTES, dir)))
      .map((file) => ({ file: rel(file), text: readFileSync(file, "utf8") }))
      .filter(({ text }) => !OVERLAY.test(text) && DRAWS_HEADER.test(text))

    it("is drawn by the header, never by the page", () => {
      const wrong = headers.flatMap(({ file, text }) =>
        headerActions(text)
          .flatMap(handMade)
          .map((found) => `${file}: ${found}`)
      )
      expect(wrong).toEqual([])
    })

    it("says what it creates", () => {
      const wrong = headers
        .filter(({ text }) => /\bprimary=[\s\S]*?label: t\("actions\./.test(text))
        .map(({ file }) => file)
      expect(wrong).toEqual([])
    })

    it("is on every list that can create", () => {
      const without = headers
        .filter(({ file }) => /-list\//.test(file) && !/\/components\//.test(file))
        .filter(({ text }) => !/\bprimary=/.test(text))
        .map(({ file }) => file.split("/")[1])
        .sort()
      expect(without).toEqual([
        // Stock comes with its product: no one creates an inventory item.
        "inventory",
        "orders",
        "policies",
        "search-indexes",
        "shipping-option-types",
        "translations",
        "workflow-executions",
      ])
    })
  })

  it("draws the tabs of every page that shares a nav entry", () => {
    const LISTS = [
      "categories/category-list",
      "product-options/product-option-list",
      "product-types/product-type-list",
      "product-tags/product-tag-list",
      // Both kinds of key are this one page.
      "api-key-management/api-key-management-list",
    ]
    expect(TAB_GROUPS.flatMap((group) => group.tabs)).toHaveLength(6)
    const wrong = LISTS.filter((dir) => {
      const header = sources(path.join(ROUTES, dir))
        .map((file) => readFileSync(file, "utf8"))
        .find((text) => DRAWS_HEADER.test(text))
      return !header || !/tabs = useSectionTabs\(\)/.test(header) || !/\btabs=\{tabs\}/.test(header)
    })
    expect(wrong).toEqual([])
  })

  it("keeps a page's tabs out of its table's card", () => {
    const lists = Object.values(PAGES).filter((dir) => /-list$/.test(dir))
    const wrong = lists.flatMap((dir) =>
      sources(path.join(ROUTES, dir))
        .filter((file) => /<SegmentedTabs\b|<Tabs\b/.test(readFileSync(file, "utf8")))
        .map(rel)
    )
    expect(wrong).toEqual([])
  })

  it("draws no list search or filter button outside the shared row", () => {
    // Drawers and forms search their own things; the two tables draw every list's row.
    const DRAWERS = ["components/table/data-table/", "components/data-table/"]
    const wrong = sources(SRC)
      .map((file) => ({ file: rel(file), text: readFileSync(file, "utf8") }))
      .filter(({ file }) => !DRAWERS.some((dir) => file.startsWith(dir)))
      .filter(({ text }) => /<(DataTableSearch|DataTableOrderBy)\b/.test(text) && !/<ListToolbar\b/.test(text))
      .map(({ file }) => file)
    expect(wrong).toEqual([])
  })

  it("reads what it checks", () => {
    expect(headerActions(`<PageHeader actions={<Button variant="primary">x</Button>} />`)).toHaveLength(1)
    expect(headerActions(`<PageHeader title="a" /> <Button variant="primary" />`)).toEqual([])
    expect(handMade(`<Button size="small" variant="secondary">`)).toEqual([])
    expect(handMade(`<Button size="small">`)).toHaveLength(1)
    expect(handMade(`<Button variant="secondary"><Link to="create">`)).toHaveLength(1)
    expect(ownTitles(`<Heading>A</Heading><Heading level="h2">B</Heading>`)).toEqual(["<Heading>"])
    expect(ownTitles(`<Heading\n  level="h1"\n  className="x">`)).toHaveLength(1)
    expect(ownTitles(`<Heading level={level}>`)).toEqual([])
    expect(ownTitles(`<h1 className="a">`)).toEqual([`<h1 className="a">`])
    expect(OVERLAY.test(`<RouteDrawer.Header>`)).toBe(true)
  })
})
