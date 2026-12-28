import {
  ArrowUturnLeft,
  DocumentSeries,
  ReceiptPercent,
  XCircle,
} from "@medusajs/icons"
import { AdminOrderLinePreview } from "@medusajs/types"
import {
  Badge,
  isUnread,
  NumberInput,
  Text,
  toast,
  Tooltip,
  unreadText,
} from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { ActionMenu } from "../../../../../components/common/action-menu"
import { Thumbnail } from "../../../../../components/common/thumbnail"
import { QUANTITY } from "../../../../../components/data-grid/numbers"
import { MoneyAmountCell } from "../../../../../components/table/table-cells/common/money-amount-cell"
import { isDefaultVariantTitle } from "../../../../../lib/default-names"
import { useEffect, useMemo } from "react"
import {
  useAddOrderEditItems,
  useRemoveOrderEditItem,
  useUpdateOrderEditAddedItem,
  useUpdateOrderEditOriginalItem,
} from "../../../../../hooks/api/order-edits"
import { TypedQuantities } from "./use-typed-quantities"

type OrderEditItemProps = {
  item: AdminOrderLinePreview
  currencyCode: string
  orderId: string
  quantities: TypedQuantities
}

function OrderEditItem({
  item,
  currencyCode,
  orderId,
  quantities,
}: OrderEditItemProps) {
  const { t } = useTranslation()

  const { mutateAsync: addItems } = useAddOrderEditItems(orderId)
  const { mutateAsync: updateAddedItem } = useUpdateOrderEditAddedItem(orderId)
  const { mutateAsync: updateOriginalItem } =
    useUpdateOrderEditOriginalItem(orderId)
  const { mutateAsync: undoAction } = useRemoveOrderEditItem(orderId)

  const isAddedItem = useMemo(
    () => !!item.actions?.find((a) => a.action === "ITEM_ADD"),
    [item]
  )

  const isItemUpdated = useMemo(
    () => !!item.actions?.find((a) => a.action === "ITEM_UPDATE"),
    [item]
  )

  const isItemRemoved = useMemo(() => {
    // To be removed item needs to have updated quantity
    const updateAction = item.actions?.find((a) => a.action === "ITEM_UPDATE")
    return !!updateAction && item.quantity === item.detail.fulfilled_quantity
  }, [item])

  const appliedPromoCodes = useMemo(() => {
    return (item.adjustments || []).map((adjustment) => adjustment.code)
  }, [item])

  /**
   * HANDLERS
   */

  const typed = quantities.typed[item.id]

  // Pagly: once the line has it, the line is what counts.
  useEffect(() => {
    if (typed && !typed.problem && Number(typed.value) === item.quantity) {
      quantities.set(item.id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.quantity])

  const onType = (value: string) => {
    const problem = isUnread(value)
      ? t("validation.unreadNumber", { number: unreadText(value) })
      : value === ""
      ? t("orders.edits.validation.quantityMissing")
      : Number(value) <= item.detail.fulfilled_quantity &&
        Number(value) !== item.quantity
      ? t("orders.edits.validation.quantityLowerThanFulfillment")
      : undefined

    quantities.set(item.id, { value, problem })
  }

  const onLeave = () => {
    if (!typed || typed.problem) {
      return
    }

    if (Number(typed.value) === item.quantity) {
      quantities.set(item.id)
      return
    }

    quantities.track(onUpdate(Number(typed.value)))
  }

  const onUpdate = async (quantity: number) => {
    const addItemAction = item.actions?.find((a) => a.action === "ITEM_ADD")

    try {
      if (addItemAction) {
        await updateAddedItem({ quantity, actionId: addItemAction.id })
      } else {
        await updateOriginalItem({ quantity, itemId: item.id })
      }
    } catch (e) {
      // Pagly: it stays under the field, and the edit isn't applied without it.
      quantities.set(item.id, {
        value: String(quantity),
        problem:
          e instanceof Error ? e.message : t("errorBoundary.defaultTitle"),
      })
    }
  }

  const onRemove = async () => {
    quantities.set(item.id)
    const addItemAction = item.actions?.find((a) => a.action === "ITEM_ADD")

    try {
      if (addItemAction) {
        await undoAction(addItemAction.id)
      } else {
        await updateOriginalItem({
          quantity: item.detail.fulfilled_quantity, //
          itemId: item.id,
        })
      }
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : t("errorBoundary.defaultTitle")
      )
    }
  }

  const onRemoveUndo = async () => {
    quantities.set(item.id)
    const updateItemAction = item.actions?.find(
      (a) => a.action === "ITEM_UPDATE"
    )

    try {
      if (updateItemAction) {
        await undoAction(updateItemAction.id) // Remove action that updated items quantity to fulfilled quantity which makes it "removed"
      }
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : t("errorBoundary.defaultTitle")
      )
    }
  }

  const onDuplicate = async () => {
    if (!item.variant_id) {
      return
    }
    try {
      await addItems({
        items: [
          {
            variant_id: item.variant_id,
            quantity: item.quantity,
          },
        ],
      })
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : t("errorBoundary.defaultTitle")
      )
    }
  }

  return (
    <div className="bg-ui-bg-subtle shadow-elevation-card-rest my-2 rounded-xl ">
      <div className="flex flex-col items-center gap-x-2 gap-y-2 p-3 text-sm md:flex-row">
        <div className="flex flex-1 items-center justify-between">
          <div className="flex flex-row items-center gap-x-3">
            <Thumbnail src={item.thumbnail} />

            <div className="flex flex-col">
              <div>
                <Text className="txt-small" as="span" weight="plus">
                  {item.title}{" "}
                </Text>

                {item.variant_sku && <span>({item.variant_sku})</span>}
              </div>
              <Text as="div" className="text-ui-fg-subtle txt-small">
                {/* Pagly: a one-version product is named by its title alone. */}
                {isDefaultVariantTitle(item.subtitle) ? null : item.subtitle}
              </Text>
            </div>
          </div>

          {isAddedItem && (
            <Badge size="2xsmall" rounded="full" color="blue" className="mr-1">
              {t("general.new")}
            </Badge>
          )}

          {isItemRemoved ? (
            <Badge size="2xsmall" rounded="full" color="red" className="mr-1">
              {t("general.removed")}
            </Badge>
          ) : (
            isItemUpdated && (
              <Badge
                size="2xsmall"
                rounded="full"
                color="orange"
                className="mr-1"
              >
                {t("general.modified")}
              </Badge>
            )
          )}
        </div>

        <div className="flex flex-1 items-center justify-between">
          <div className="flex flex-grow items-center gap-2">
            <div className="flex flex-col gap-y-1">
              <NumberInput
                className="bg-ui-bg-base txt-small w-[67px] rounded-lg"
                aria-label={t("fields.qty")}
                decimalsLimit={QUANTITY.decimals}
                disabled={
                  !typed && item.detail.fulfilled_quantity === item.quantity
                }
                value={typed?.value ?? item.quantity}
                problem={typed?.problem}
                onValueChange={(value) => onType(value ?? "")}
                onBlur={onLeave}
              />
            </div>
            <Text className="txt-small text-ui-fg-subtle">
              {t("fields.qty")}
            </Text>

            {appliedPromoCodes.length > 0 && (
              <div className="flex flex-shrink pt-[2px]">
                <Tooltip
                  content={
                    <span className="text-pretty">
                      {appliedPromoCodes.map((code) => (
                        <div key={code}>{code}</div>
                      ))}
                    </span>
                  }
                >
                  <ReceiptPercent className="text-ui-fg-subtle font-normal" />
                </Tooltip>
              </div>
            )}
          </div>

          <div className="text-ui-fg-subtle txt-small mr-2 flex flex-shrink-0">
            <MoneyAmountCell currencyCode={currencyCode} amount={item.total} />
          </div>

          <ActionMenu
            groups={[
              {
                actions: [
                  {
                    label: t("actions.duplicate"),
                    onClick: onDuplicate,
                    icon: <DocumentSeries />,
                  },
                ],
              },
              {
                actions: [
                  !isItemRemoved
                    ? {
                        label: t("actions.remove"),
                        onClick: onRemove,
                        icon: <XCircle />,
                        disabled:
                          item.detail.fulfilled_quantity === item.quantity,
                      }
                    : {
                        label: t("actions.undo"),
                        onClick: onRemoveUndo,
                        icon: <ArrowUturnLeft />,
                      },
                ].filter(Boolean),
              },
            ]}
          />
        </div>
      </div>
    </div>
  )
}

export { OrderEditItem }
