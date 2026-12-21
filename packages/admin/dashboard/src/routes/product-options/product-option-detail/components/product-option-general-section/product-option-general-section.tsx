import { HttpTypes } from "@medusajs/types"
import { Badge, Container, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

/** Pagly: the option's name and menu are in the page header. */
export const ProductOptionGeneralSection = ({
  productOption,
}: {
  productOption: HttpTypes.AdminProductOption
}) => {
  const { t } = useTranslation()

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <div className="text-ui-fg-subtle grid grid-cols-2 items-center">
          <Text size="small" leading="compact" weight="plus">
            {t("fields.type")}
          </Text>
          <div className="flex items-center">
            <Badge
              size="xsmall"
              color={productOption.is_exclusive ? "grey" : "blue"}
            >
              {t(
                `general.${productOption.is_exclusive ? "exclusive" : "global"}`
              )}
            </Badge>
          </div>
        </div>
      </div>
    </Container>
  )
}
