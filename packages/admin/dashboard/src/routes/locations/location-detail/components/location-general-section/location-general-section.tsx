import { ArchiveBox, Buildings, Channels, PencilSquare, Trash } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { Container, Heading, Text, toast, usePrompt } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link, useNavigate } from "react-router-dom"

import { ActionMenu } from "../../../../../components/common/action-menu"
import { useDeleteStockLocation } from "../../../../../hooks/api/stock-locations"
import { getFormattedAddress } from "../../../../../lib/addresses"

// Pagly: a location is where the store keeps stock and sends from. Its
// shipping (zones, prices, carriers, pickup) is set on the Envíos page, so the
// location shows one row that leads there instead of its own shipping and
// pickup cards; the service zone and option routes stay for support by URL.
// Sales channels and fulfillment providers are in the location's menu.
// See PAGLY-CORE-DIVERGENCE.md.

type LocationGeneralSectionProps = {
  location: HttpTypes.AdminStockLocation
}

export const LocationGeneralSection = ({
  location,
}: LocationGeneralSectionProps) => {
  return (
    <>
      <Container className="p-0">
        <div className="flex items-center justify-between px-6 py-4">
          <div>
            <Heading>{location.name}</Heading>
            <Text className="text-ui-fg-subtle txt-small">
              {getFormattedAddress({
                address: location.address as
                  | HttpTypes.AdminOrderAddress
                  | undefined,
              }).join(", ")}
            </Text>
          </div>
          <Actions location={location} />
        </div>
      </Container>
      <ShippingRow />
    </>
  )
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

const Actions = ({ location }: { location: HttpTypes.AdminStockLocation }) => {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { mutateAsync } = useDeleteStockLocation(location.id)
  const prompt = usePrompt()

  const handleDelete = async () => {
    const res = await prompt({
      title: t("general.areYouSure"),
      description: t("stockLocations.delete.confirmation", {
        name: location.name,
      }),
      verificationText: location.name,
      verificationInstruction: t("general.typeToConfirm"),
      confirmText: t("actions.delete"),
      cancelText: t("actions.cancel"),
    })

    if (!res) {
      return
    }

    await mutateAsync(undefined, {
      onSuccess: () => {
        toast.success(
          t("stockLocations.delete.successToast", {
            name: location.name,
          })
        )
        navigate("/settings/locations", { replace: true })
      },
      onError: (e) => {
        toast.error(e.message)
      },
    })
  }

  return (
    <ActionMenu
      groups={[
        {
          actions: [
            {
              icon: <PencilSquare />,
              label: t("actions.edit"),
              to: `edit`,
            },
            {
              icon: <ArchiveBox />,
              label: t("stockLocations.edit.viewInventory"),
              to: `/inventory?location_id=${location.id}`,
            },
          ],
        },
        {
          // Pagly: the side cards these were on are gone from the page.
          actions: [
            {
              icon: <Channels />,
              label: t("stockLocations.salesChannels.header"),
              to: "sales-channels",
            },
            {
              icon: <Buildings />,
              label: t("stockLocations.fulfillmentProviders.header"),
              to: "fulfillment-providers",
            },
          ],
        },
        {
          actions: [
            {
              icon: <Trash />,
              label: t("actions.delete"),
              onClick: handleDelete,
            },
          ],
        },
      ]}
    />
  )
}
