import { useMemo, useState } from "react"
import { HeartBroken } from "@medusajs/icons"
import type { FieldValues, Control } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { AdminOrderLinePreview } from "@medusajs/types"
import {
  Button,
  isUnread,
  numberForForm,
  NumberInput,
  Popover,
  toast,
} from "@medusajs/ui"

import { Form } from "../../../../../components/common/form"
import {
  useAddDismissItems,
  useRemoveDismissItem,
  useUpdateDismissItem,
} from "../../../../../hooks/api/returns"
import { FieldSaves } from "../../../../../hooks/use-field-saves"

// Simpler type of `UseFormReturn` as it causes type check slowness
export type DismissedQuantityForm = {
  control: Control<FieldValues>
  setValue: (
    name: `items.${number}.dismissed_quantity`,
    value: number | null | undefined,
    options?: {
      shouldTouch?: boolean
      shouldDirty?: boolean
    }
  ) => void
}

type DismissedQuantityProps = {
  returnId: string
  orderId: string
  index: number
  item: AdminOrderLinePreview
  /** Pagly: how many units of the line the return still waits for. */
  toReceive: number
  form: DismissedQuantityForm
  saves: FieldSaves
}

function DismissedQuantity({
  form,
  item,
  toReceive,
  index,
  returnId,
  orderId,
  saves,
}: DismissedQuantityProps) {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)

  const { mutateAsync: addDismissedItems } = useAddDismissItems(
    returnId,
    orderId
  )

  const { mutateAsync: updateDismissedItems } = useUpdateDismissItem(
    returnId,
    orderId
  )

  const { mutateAsync: removeDismissedItems } = useRemoveDismissItem(
    returnId,
    orderId
  )

  // quantities only for this return
  const [dismissedQuantity] = useMemo(() => {
    const dismissedAction = item.actions?.find(
      (a) => a.action === "RECEIVE_DAMAGED_RETURN_ITEM"
    )

    return [dismissedAction?.details?.quantity as number]
  }, [item])

  /** Pagly: answers `false` when the quantity isn't taken. */
  const onDismissedQuantityChanged = async (value: number | null) => {
    // TODO: if out of bounds prevent sending and notify user

    const action = item.actions?.find(
      (a) => a.action === "RECEIVE_DAMAGED_RETURN_ITEM"
    )

    if (typeof value === "number" && value < 0) {
      form.setValue(`items.${index}.dismissed_quantity`, dismissedQuantity, {
        shouldTouch: true,
        shouldDirty: true,
      })

      toast.error(t("orders.returns.receive.toast.errorNegativeValue"))

      return false
    }

    const undamaged =
      (item.actions?.find((a) => a.action === "RECEIVE_RETURN_ITEM")?.details
        ?.quantity as number) ?? 0

    if (typeof value === "number" && value > toReceive - undamaged) {
      form.setValue(`items.${index}.dismissed_quantity`, dismissedQuantity, {
        shouldTouch: true,
        shouldDirty: true,
      })

      toast.error(t("orders.returns.receive.toast.errorLargeDamagedValue"))

      return false
    }

    try {
      if (value) {
        if (!action) {
          await addDismissedItems({
            items: [{ id: item.id, quantity: value }],
          })
        } else {
          await updateDismissedItems({ actionId: action.id, quantity: value })
        }
      } else {
        if (action) {
          // remove damaged item if value is unset and it was added before
          await removeDismissedItems(action.id)
        }
      }
    } catch (e) {
      // Pagly: what will be written off is what is on the page.
      form.setValue(`items.${index}.dismissed_quantity`, dismissedQuantity, {
        shouldTouch: true,
        shouldDirty: true,
      })

      toast.error(
        e instanceof Error ? e.message : t("errorBoundary.defaultTitle")
      )

      return false
    }
  }

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <Popover.Trigger asChild>
        <Button className="flex gap-2 px-2" variant="secondary" type="button">
          <div>
            <HeartBroken />
          </div>
          {!!dismissedQuantity && <span>{dismissedQuantity}</span>}
        </Button>
      </Popover.Trigger>
      <Popover.Content align="center">
        <div className="flex flex-col p-2">
          <span className="txt-small text-ui-fg-subtle mb-2 font-medium">
            {t("orders.returns.receive.writeOffInputLabel")}
          </span>
          <Form.Field
            control={form.control}
            name={`items.${index}.dismissed_quantity`}
            render={({ field: { onChange, value, ...field } }) => {
              return (
                <Form.Item className="w-full">
                  <Form.Control>
                    <NumberInput
                      value={value}
                      className="bg-ui-bg-field-component text-right [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                      onValueChange={(value) => onChange(numberForForm(value))}
                      {...field}
                      onBlur={() => {
                        field.onBlur()
                        // Pagly: one that couldn't be read stays in its field.
                        if (!isUnread(value)) {
                          saves.track(onDismissedQuantityChanged(value))
                        }
                      }}
                    />
                  </Form.Control>
                </Form.Item>
              )
            }}
          />
        </div>
      </Popover.Content>
    </Popover>
  )
}

export default DismissedQuantity
