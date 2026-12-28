import { PageHeader } from "@medusajs/dashboard/components"
import { orderNumber } from "@medusajs/dashboard/lib"
import { Channels, Trash } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { Badge, Copy, Skeleton, toast, usePrompt } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link, useNavigate } from "react-router-dom"
import { useRegion } from "../../hooks/api/regions"
import { useDate } from "../../hooks/common/use-date"
import { ActionMenu } from "../common/action-menu"
import { useDeleteDraftOrder } from "../../hooks/api/draft-orders"

interface GeneralSectionProps {
  order: HttpTypes.AdminOrder
}

export const GeneralSection = ({ order }: GeneralSectionProps) => {
  // Pagly: copy comes from the plugin's catalogs in src/admin/i18n.
  const { t } = useTranslation()
  const { getFullDate } = useDate()
  const navigate = useNavigate()
  const prompt = usePrompt()

  const { mutateAsync: deleteDraftOrder, isPending: isDeleting } =
    useDeleteDraftOrder()

  const { region, isPending, isError, error } = useRegion(
    order.region_id!,
    undefined,
    {
      enabled: !!order.region_id,
    }
  )

  const isRegionLoaded = !!region && !isPending

  if (isError) {
    throw error
  }

  // Pagly: the store's own number, the one it keeps as an order.
  const number = orderNumber(order) ?? ""

  // Pagly: the page's header, as every other detail page has it.
  return (
    <PageHeader
      title={t("draftOrders.general.title", { number })}
      badges={
        <>
          <Copy content={number} />
          {isRegionLoaded ? (
            <Badge size="2xsmall" rounded="full" asChild>
              <Link to={`/settings/regions/${region?.id}`}>{region?.name}</Link>
            </Badge>
          ) : (
            <Skeleton className="h-5 w-14 rounded-full" />
          )}
        </>
      }
      facts={[
        getFullDate({ date: order.created_at, includeTime: true }),
        order.sales_channel?.name,
      ]}
      menu={
        <ActionMenu
          variant="primary"
          groups={[
            {
              actions: [
                {
                  label: t("salesChannels.editSalesChannel"),
                  icon: <Channels />,
                  to: "sales-channel",
                },
                {
                  label: t("draftOrders.general.delete"),
                  icon: <Trash />,
                  onClick: async () => {
                    // Pagly: deleting a draft asks first, like other deletes.
                    const confirmed = await prompt({
                      title: t("general.areYouSure"),
                      description: t("draftOrders.deleteWarning", {
                        id: number,
                      }),
                      confirmText: t("actions.delete"),
                      cancelText: t("actions.cancel"),
                    })

                    if (!confirmed) {
                      return
                    }

                    try {
                      await deleteDraftOrder(order.id)
                      navigate("/draft-orders")
                    } catch (error: any) {
                      toast.error(error.message)
                    }
                  },
                  disabled: isDeleting,
                },
              ],
            },
          ]}
        />
      }
    />
  )
}
