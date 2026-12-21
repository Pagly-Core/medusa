import { HttpTypes } from "@medusajs/types"
import { Container, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

type UserGeneralSectionProps = {
  user: HttpTypes.AdminUser
}

export const UserGeneralSection = ({ user }: UserGeneralSectionProps) => {
  const { t } = useTranslation()

  const name = [user.first_name, user.last_name].filter(Boolean).join(" ")

  return (
    <Container className="divide-y p-0">
      <div className="text-ui-fg-subtle grid grid-cols-2 items-center px-6 py-4">
        <Text size="small" leading="compact" weight="plus">
          {t("fields.name")}
        </Text>
        <Text size="small" leading="compact">
          {name ?? "-"}
        </Text>
      </div>
    </Container>
  )
}
