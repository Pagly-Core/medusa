import { HttpTypes } from "@medusajs/types"
import { Container, Heading, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

// Pagly: a location is where the store keeps stock and sends from. Its
// shipping (zones, prices, carriers, pickup) is set on the Envíos page, so the
// location shows one row that leads there instead of its own shipping and
// pickup cards; the service zone and option routes stay for support by URL.
// Sales channels and fulfillment providers are in the location's menu.
// See PAGLY-CORE-DIVERGENCE.md.

type LocationGeneralSectionProps = {
  location: HttpTypes.AdminStockLocation
}

// The location's name, address and menu are the page header's
// (location-detail.tsx); its card held nothing else, so it is gone.
export const LocationGeneralSection = (_: LocationGeneralSectionProps) => {
  return <ShippingRow />
}

/** The one way to this location's shipping: the Envíos page. */
const ShippingRow = () => {
  const { t } = useTranslation()

  return (
    <Container className="flex items-center justify-between gap-x-4 px-6 py-4">
      <div>
        <Heading level="h2">{t("stockLocations.shippingRow.title")}</Heading>
        <Text className="text-ui-fg-subtle txt-small">
          {t("stockLocations.shippingRow.description")}
        </Text>
      </div>
      <Link
        to="/settings/envios"
        className="txt-compact-small-plus text-ui-fg-interactive hover:text-ui-fg-interactive-hover shrink-0"
      >
        {t("stockLocations.shippingRow.action")}
      </Link>
    </Container>
  )
}
