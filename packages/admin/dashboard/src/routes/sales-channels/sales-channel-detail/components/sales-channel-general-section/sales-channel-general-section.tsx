import { SalesChannelDTO } from "@medusajs/types"
import { Container, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

type SalesChannelGeneralSectionProps = {
  salesChannel: SalesChannelDTO
}

export const SalesChannelGeneralSection = ({
  salesChannel,
}: SalesChannelGeneralSectionProps) => {
  const { t } = useTranslation()

  return (
    <Container className="divide-y p-0">
      <div className="text-ui-fg-subtle grid grid-cols-2 items-start px-6 py-4">
        <Text size="small" leading="compact" weight="plus">
          {t("fields.description")}
        </Text>
        <Text size="small" leading="compact">
          {salesChannel.description || "-"}
        </Text>
      </div>
    </Container>
  )
}
