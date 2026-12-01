import { Channels } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { Container } from "@medusajs/ui"
import { ComponentType } from "react"
import { useTranslation } from "react-i18next"

import { ActionMenu } from "../../../../../components/common/action-menu"
import { StatusBadge } from "../../../../../components/common/status-badge"
import { useExtension } from "../../../../../providers/extension-provider"
import { CardHeading, CardRow } from "../card-parts"
import { isInStore } from "../product-header/product-header"

/** What a plugin part in `product.details.where` receives: it renders rows. */
type WherePartProps = { data: HttpTypes.AdminProduct }

/**
 * Pagly: Dónde se vende. Whether the online store shows it, then the plugin
 * rows about where else it sells (agents, favourites). Sales channels are in
 * the menu: their names are the engine's, never shown.
 */
export const ProductWhereSection = ({
  product,
}: {
  product: HttpTypes.AdminProduct
}) => {
  const { t } = useTranslation()
  const { getWidgets } = useExtension()
  const parts = getWidgets(
    "product.details.where" as any
  ) as ComponentType<WherePartProps>[]

  const inStore = isInStore(product)
  // Pagly: whether a shopper can see it, never the engine's status word.
  const state = inStore
    ? { tone: "green" as const, text: t("products.page.where.visible") }
    : product.status === "published"
    ? { tone: "amber" as const, text: t("products.page.where.notInStore") }
    : { tone: "grey" as const, text: t("products.page.where.hidden") }

  return (
    <Container className="divide-y p-0">
      <CardHeading
        title={t("products.page.where.title")}
        tools={
          <ActionMenu
            groups={[
              {
                actions: [
                  {
                    label: t("products.page.where.channels"),
                    to: "sales-channels",
                    icon: <Channels />,
                  },
                ],
              },
            ]}
          />
        }
      />
      <CardRow label={t("products.page.where.store")}>
        <span className="inline-flex justify-end">
          <StatusBadge tone={state.tone}>{state.text}</StatusBadge>
        </span>
      </CardRow>
      {parts.map((Part, index) => (
        <Part key={index} data={product} />
      ))}
    </Container>
  )
}
