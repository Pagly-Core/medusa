import { Container, Heading, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { ProductVariantDTO } from "@medusajs/types"
import { Thumbnail } from "../../../../../components/common/thumbnail"
import { isColourOption, swatchHex } from "../../../../../lib/colour-swatches"
import {
  getOptionValues,
  getVariantTitle,
} from "../../../../../lib/default-names"

type InventoryItemVariantsSectionProps = {
  variants: ProductVariantDTO[]
}

/**
 * Pagly: Variante asociada, the variant (or variants, for a kit) this item
 * stocks: its photo, product, colour and options, and Abrir to its page.
 */
export const InventoryItemVariantsSection = ({
  variants,
}: InventoryItemVariantsSectionProps) => {
  const { t } = useTranslation()

  if (!variants?.length) {
    return null
  }

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between p-5">
        <Heading level="h2">
          {t("inventory.item.variant", { count: variants.length })}
        </Heading>
      </div>

      <div className="flex flex-col gap-2.5 p-5">
        {variants.map((variant) => {
          const link = variant.product
            ? `/products/${variant.product.id}/variants/${variant.id}`
            : null
          const options = (variant.options ?? []) as {
            value?: string
            option?: { title?: string }
          }[]
          const colour = options.find((o) => isColourOption(o.option?.title))
          const hex = colour?.value ? swatchHex(colour.value) : null

          return (
            <div
              key={variant.id}
              className="flex items-center gap-3 rounded-lg border border-[#e4e4e4] bg-[#fafafa] px-[15px] py-2.5"
            >
              <Thumbnail
                size="large"
                src={(variant as { thumbnail?: string }).thumbnail ?? variant.product?.thumbnail}
              />
              <div className="flex min-w-0 flex-1 flex-col">
                {/* Pagly: a one-version product shows its title and no default option value. */}
                <Text size="small" leading="compact" weight="plus" className="truncate">
                  {variant.product?.title ??
                    getVariantTitle(variant.title, variant.product?.title)}
                </Text>
                <Text
                  size="small"
                  leading="compact"
                  className="text-ui-fg-subtle flex items-center gap-x-1.5 truncate"
                >
                  {hex && (
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-[2px] border border-black/10"
                      style={{ background: hex }}
                    />
                  )}
                  {getOptionValues(variant.options).join(" · ")}
                </Text>
              </div>
              {link && (
                <Link
                  to={link}
                  className="txt-compact-small-plus text-ui-fg-interactive hover:text-ui-fg-interactive-hover"
                >
                  {t("inventory.item.open")}
                </Link>
              )}
            </div>
          )
        })}
      </div>
    </Container>
  )
}
