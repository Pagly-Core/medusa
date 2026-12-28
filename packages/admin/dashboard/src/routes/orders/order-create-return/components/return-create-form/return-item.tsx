import { useTranslation } from "react-i18next"

// Pagly: numbers here go through the ui package's one reader (`readNumber`).
import {
  IconButton,
  Input,
  isUnread,
  numberForForm,
  NumberInput,
  Text,
} from "@medusajs/ui"
import { UseFormReturn } from "react-hook-form"
import {
  HttpTypes,
  AdminOrderLineItem,
  AdminOrderLinePreview,
} from "@medusajs/types"
import { DocumentText, XCircle, XMark } from "@medusajs/icons"

import { Thumbnail } from "../../../../../components/common/thumbnail"
import { MoneyAmountCell } from "../../../../../components/table/table-cells/common/money-amount-cell"
import { Form } from "../../../../../components/common/form"
import {
  Action,
  ActionMenu,
} from "../../../../../components/common/action-menu"

type OrderEditItemProps = {
  item: AdminOrderLineItem
  previewItem: AdminOrderLinePreview
  currencyCode: string
  index: number

  onRemove: () => void
  onUpdate: (payload: HttpTypes.AdminUpdateReturnItems) => void

  form: UseFormReturn<any>
}

function ReturnItem({
  item,
  previewItem,
  currencyCode,
  form,
  onRemove,
  onUpdate,
  index,
}: OrderEditItemProps) {
  const { t } = useTranslation()

  const formItem = form.watch(`items.${index}`)

  const showNote = typeof formItem.note === "string"

  return (
    <div className="bg-ui-bg-subtle shadow-elevation-card-rest my-2 rounded-xl ">
      <div className="flex flex-col items-center gap-x-2 gap-y-2 border-b p-3 text-sm md:flex-row">
        <div className="flex flex-1 items-center gap-x-3">
          <Thumbnail src={item.thumbnail} />
          <div className="flex flex-col">
            <div>
              <Text className="txt-small" as="span" weight="plus">
                {item.title}{" "}
              </Text>
              {item.variant_sku && <span>({item.variant_sku})</span>}
            </div>
            <Text as="div" className="text-ui-fg-subtle txt-small">
              {item.product_title}
            </Text>
          </div>
        </div>

        <div className="flex flex-1 justify-between">
          <div className="flex flex-grow items-center gap-2">
            <Form.Field
              control={form.control}
              name={`items.${index}.quantity`}
              render={({ field }) => {
                return (
                  <Form.Item>
                    <Form.Control>
                      <NumberInput
                        className="bg-ui-bg-base txt-small w-[67px] rounded-lg"
                        min={1}
                        max={item.quantity}
                        {...field}
                        onValueChange={(value) => {
                          const payload = numberForForm(value)
                          field.onChange(payload)

                          if (payload && !isUnread(payload)) {
                            // todo: move on blur
                            onUpdate({ quantity: payload })
                          }
                        }}
                      />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )
              }}
            />
            <Text className="txt-small text-ui-fg-subtle">
              {t("fields.qty")}
            </Text>
          </div>

          <div className="text-ui-fg-subtle txt-small mr-2 flex flex-shrink-0">
            <MoneyAmountCell
              currencyCode={currencyCode}
              amount={previewItem.return_requested_total}
            />
          </div>

          <ActionMenu
            groups={[
              {
                actions: [
                  !showNote && {
                    label: t("actions.addNote"),
                    onClick: () => form.setValue(`items.${index}.note`, ""),
                    icon: <DocumentText />,
                  },
                  {
                    label: t("actions.remove"),
                    onClick: onRemove,
                    icon: <XCircle />,
                  },
                ].filter(Boolean) as Action[],
              },
            ]}
          />
        </div>
      </div>
      <>
        {/* NOTE*/}
        {showNote && (
          <div className="grid grid-cols-1 gap-2 p-3 md:grid-cols-2">
            <div>
              <Form.Label>{t("orders.returns.note")}</Form.Label>
              <Form.Hint className="!mt-1">
                {t("orders.returns.noteHint")}
              </Form.Hint>
            </div>

            <div className="flex items-center gap-1">
              <div className="flex-grow">
                <Form.Field
                  control={form.control}
                  name={`items.${index}.note`}
                  render={({ field: { ref, onChange, ...field } }) => {
                    return (
                      <Form.Item>
                        <Form.Control>
                          <Input
                            onChange={onChange}
                            {...field}
                            onBlur={() =>
                              onUpdate({ internal_note: field.value })
                            }
                            className="bg-ui-bg-field-component hover:bg-ui-bg-field-component-hover"
                          />
                        </Form.Control>
                        <Form.ErrorMessage />
                      </Form.Item>
                    )
                  }}
                />
              </div>
              <IconButton
                type="button"
                className="flex-shrink"
                variant="transparent"
                onClick={() => {
                  form.setValue(`items.${index}.note`, {
                    shouldDirty: true,
                    shouldTouch: true,
                  })
                  onUpdate({ internal_note: null })
                }}
              >
                <XMark className="text-ui-fg-muted" />
              </IconButton>
            </div>
          </div>
        )}
      </>
    </div>
  )
}

export { ReturnItem }
