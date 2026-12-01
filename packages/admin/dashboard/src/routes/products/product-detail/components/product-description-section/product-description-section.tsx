import { HttpTypes } from "@medusajs/types"
import { Container, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { richTextToPlain } from "../../../../../components/inputs/rich-text-input"
import { RichTextView } from "../../../../../components/common/rich-text-view"
import { useExtension } from "../../../../../providers/extension-provider"
import { CardHeading, CardRow } from "../card-parts"

/**
 * Pagly: Descripción, as the shopper reads it: the subtitle, the text with
 * its paragraphs, lists and pictures, and the material when it has one. The
 * product's address is in Cómo se ve en Google.
 */
export const ProductDescriptionSection = ({
  product,
}: {
  product: HttpTypes.AdminProduct
}) => {
  const { t } = useTranslation()
  const { getDisplays } = useExtension()
  const text = (richTextToPlain(product.description ?? "") ?? "").trim()

  return (
    <Container className="divide-y p-0">
      <CardHeading
        title={t("products.page.description.title")}
        editTo="edit"
        editLabel={t("products.page.description.edit")}
      />
      <div className="flex flex-col gap-y-1.5 p-5">
        {product.subtitle && (
          <Text size="small" leading="compact" weight="plus">
            {product.subtitle}
          </Text>
        )}
        {text ? (
          <RichTextView html={product.description ?? ""} />
        ) : (
          <Text size="small" className="text-ui-fg-subtle">
            {t("products.page.description.empty")}
          </Text>
        )}
      </div>
      {product.material && (
        <CardRow label={t("fields.material")}>{product.material}</CardRow>
      )}
      {getDisplays("product", "general").map((Display, index) => (
        <Display key={index} data={product} />
      ))}
    </Container>
  )
}
