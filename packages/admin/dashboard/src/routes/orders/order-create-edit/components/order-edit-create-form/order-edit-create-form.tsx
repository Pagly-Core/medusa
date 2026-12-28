import { zodResolver } from "@hookform/resolvers/zod"
import type { FetchError } from "@medusajs/js-sdk"
import { AdminOrder, AdminOrderPreview } from "@medusajs/types"
import { Button, Heading, Input, Switch, toast, usePrompt } from "@medusajs/ui"
import { type MutableRefObject, useRef } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"

import {
  RouteFocusModal,
  useRouteModal,
} from "../../../../../components/modals"
import { useLeft } from "../../../../../components/modals/hooks/use-left"

import { Form } from "../../../../../components/common/form"
import { KeyboundForm } from "../../../../../components/utilities/keybound-form"
import {
  orderEditItemsKey,
  useCancelOrderEdit,
  useConfirmOrderEdit,
  useRequestOrderEdit,
} from "../../../../../hooks/api/order-edits"
import {
  ordersQueryKeys,
  useUpdateOrderChange,
} from "../../../../../hooks/api/orders"
import { sdk } from "../../../../../lib/client"
import {
  getStylizedAmount,
  isAmountLessThenRoundingError,
} from "../../../../../lib/money-amount-helpers"
import { queryClient } from "../../../../../lib/query-client"
import { isUnheard } from "../../../common/extra-refund"
import { OrderEditItemsSection } from "./order-edit-items-section"
import { CreateOrderEditSchemaType, OrderEditCreateSchema } from "./schema"

/** Pagly: once no line of the edit is being saved any more. */
const linesSaved = (orderId: string) =>
  new Promise<void>((resolve) => {
    const check = () => {
      if (!queryClient.isMutating({ mutationKey: orderEditItemsKey(orderId) })) {
        stop()
        resolve()
      }
    }
    const stop = queryClient.getMutationCache().subscribe(check)
    check()
  })

type ReturnCreateFormProps = {
  order: AdminOrder
  preview: AdminOrderPreview
  /** Set while the edit is applied, and left set once it is: the order may be read without it. */
  isApplying: MutableRefObject<boolean>
}

export const OrderEditCreateForm = ({
  order,
  preview,
  isApplying,
}: ReturnCreateFormProps) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()

  /**
   * MUTATIONS
   */

  const { mutateAsync: cancelOrderEditRequest, isPending: isCanceling } =
    useCancelOrderEdit(order.id)

  const { mutateAsync: requestOrderEdit, isPending: isRequesting } =
    useRequestOrderEdit(order.id)

  const { mutateAsync: confirmOrderEdit, isPending: isConfirming } =
    useConfirmOrderEdit(order.id)

  const { mutateAsync: updateOrderChange, isPending: isSavingNote } =
    useUpdateOrderChange(preview?.order_change?.id ?? "")

  // Pagly: from the note to the confirmation, one press.
  const isSending = isSavingNote || isRequesting || isConfirming
  const isRequestRunning = isCanceling || isSending

  /**
   * FORM
   */
  const form = useForm<CreateOrderEditSchemaType>({
    defaultValues: () => {
      return Promise.resolve({
        note: "",
        send_notification: false,
      })
    },
    resolver: zodResolver(OrderEditCreateSchema),
  })

  const prompt = usePrompt()

  // Pagly: what is left once the change is in, to collect or to give back.
  const left = preview.summary.pending_difference
  const goesBack =
    left < 0 && !isAmountLessThenRoundingError(left, order.currency_code)

  // Pagly: whoever closed it meanwhile isn't moved by the answer.
  const hasLeft = useLeft()
  const leave = () => {
    if (!hasLeft.current) {
      handleSuccess()
    }
  }

  // Pagly: a quantity is saved as its field is left, which pressing Confirm
  // does. A line that was changed says how, and one taken away may be gone.
  const hasChanges = async () => {
    await linesSaved(order.id)
    const { items } = await queryClient
      .fetchQuery({
        queryKey: ordersQueryKeys.preview(order.id),
        queryFn: () => sdk.admin.order.retrievePreview(order.id),
        staleTime: 0,
      })
      .then((read) => read.order)
      .catch(() => preview)

    return (
      items.length !== order.items.length ||
      items.some(({ actions }) => !!actions?.length)
    )
  }
  const isAsking = useRef(false)

  const handleSubmit = form.handleSubmit(async (data) => {
    // Pagly: pressed twice, or sent again by the keyboard while the button waits.
    if (isAsking.current || isApplying.current) {
      return
    }
    isAsking.current = true
    // Pagly: a blank edit would be applied too, and make the payment again.
    if (!(await hasChanges())) {
      isAsking.current = false
      toast.error(t("orders.edits.nothingChanged"))
      return
    }
    let isConfirmed = false

    try {
      const res = await prompt({
        title: t("general.areYouSure"),
        description: t("orders.edits.confirmText"),
        confirmText: t("actions.continue"),
        cancelText: t("actions.cancel"),
        variant: "confirmation",
      }).finally(() => (isAsking.current = false))

      if (!res) {
        return
      }

      isApplying.current = true
      if (data.note && preview?.order_change?.id) {
        await updateOrderChange({ internal_note: data.note })
      }

      // Pagly: asked for, which keeps whether the customer is told, and applied
      // at once: nobody else can accept it.
      await requestOrderEdit({ no_notification: !data.send_notification })
      isConfirmed = true
      await confirmOrderEdit()

      toast.success(t("orders.edits.toast.confirmedSuccessfully"))
      leave()
    } catch (e) {
      // Pagly: it may have been applied with only the answer lost. Nobody here
      // knows, and the order's page does once it is read again.
      if (isConfirmed && isUnheard(e as FetchError)) {
        toast.warning(t("orders.edits.toast.unheard"))
        queryClient.invalidateQueries({ queryKey: ["orders", "detail"] })
        leave()
        return
      }

      isApplying.current = false
      toast.error(t("general.error"), {
        description:
          e instanceof Error ? e.message : t("errorBoundary.defaultTitle"),
      })
    }
  })

  return (
    <RouteFocusModal.Form
      form={form}
      onClose={(isSubmitSuccessful) => {
        // Pagly: nor one that is being applied, which would race with it.
        if (!isSubmitSuccessful && !isApplying.current) {
          cancelOrderEditRequest(undefined, {
            onSuccess: () => {
              toast.success(t("orders.edits.cancelSuccessToast"))
            },
            onError: (error) => {
              toast.error(error.message)
            },
          })
        }
      }}
    >
      <KeyboundForm onSubmit={handleSubmit} className="flex h-full flex-col">
        <RouteFocusModal.Header />

        <RouteFocusModal.Body className="flex size-full justify-center overflow-y-auto">
          <div className="mt-16 w-[720px] max-w-[100%] px-4 md:p-0">
            <Heading level="h1">{t("orders.edits.create")}</Heading>

            <OrderEditItemsSection preview={preview} order={order} />

            {/* TOTALS SECTION*/}
            <div className="mt-8 border-y border-dotted py-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="txt-small text-ui-fg-subtle">
                  {t("orders.edits.currentTotal")}
                </span>

                <span className="txt-small text-ui-fg-subtle">
                  {getStylizedAmount(order.total, order.currency_code)}
                </span>
              </div>

              <div className="mb-2 flex items-center justify-between">
                <span className="txt-small text-ui-fg-subtle">
                  {t("orders.edits.newTotal")}
                </span>

                <span className="txt-small text-ui-fg-subtle">
                  {getStylizedAmount(preview.total, order.currency_code)}
                </span>
              </div>

              <div className="mb-2 flex items-center justify-between">
                <span className="txt-small text-ui-fg-subtle">
                  {t("orders.edits.amountPaid")}
                </span>

                <span className="txt-small text-ui-fg-subtle">
                  {getStylizedAmount(
                    preview.summary.transaction_total,
                    order.currency_code
                  )}
                </span>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-dotted pt-4">
                <span className="txt-small font-medium">
                  {t(
                    goesBack
                      ? "orders.edits.toGiveBack"
                      : "orders.edits.leftToCollect"
                  )}
                </span>
                <span className="txt-small font-medium">
                  {getStylizedAmount(Math.abs(left), order.currency_code)}
                </span>
              </div>
            </div>

            {/* NOTE*/}
            <Form.Field
              control={form.control}
              name="note"
              render={({ field }) => {
                return (
                  <Form.Item>
                    <div className="mt-8 flex">
                      <div className="block flex-1">
                        <Form.Label>{t("fields.note")}</Form.Label>
                        <Form.Hint className="!mt-1">
                          {t("orders.edits.noteHint")}
                        </Form.Hint>
                      </div>
                      <div className="w-full flex-1 flex-grow">
                        <Form.Control>
                          <Input {...field} placeholder={t("fields.note")} />
                        </Form.Control>
                      </div>
                    </div>
                  </Form.Item>
                )
              }}
            />

            {/* SEND NOTIFICATION*/}
            <div className="bg-ui-bg-field mt-8 rounded-lg border py-2 pl-2 pr-4">
              <Form.Field
                control={form.control}
                name="send_notification"
                render={({ field: { onChange, value, ...field } }) => {
                  return (
                    <Form.Item>
                      <div className="flex items-center">
                        <Form.Control className="mr-4 self-start">
                          <Switch
                            dir="ltr"
                            className="mt-[2px] rtl:rotate-180"
                            checked={!!value}
                            onCheckedChange={onChange}
                            {...field}
                          />
                        </Form.Control>
                        <div className="block">
                          <Form.Label>
                            {t("orders.edits.sendNotification")}
                          </Form.Label>
                          <Form.Hint className="!mt-1">
                            {t("orders.edits.sendNotificationHint")}
                          </Form.Hint>
                        </div>
                      </div>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )
                }}
              />
            </div>

            <div className="p-8" />
          </div>
        </RouteFocusModal.Body>
        <RouteFocusModal.Footer>
          <div className="flex w-full items-center justify-end gap-x-4">
            <div className="flex items-center justify-end gap-x-2">
              <RouteFocusModal.Close asChild>
                <Button
                  type="button"
                  variant="secondary"
                  size="small"
                  disabled={isSending}
                >
                  {t("orders.edits.cancel")}
                </Button>
              </RouteFocusModal.Close>
              <Button
                key="submit-button"
                type="submit"
                variant="primary"
                size="small"
                isLoading={isRequestRunning}
              >
                {t("orders.edits.confirm")}
              </Button>
            </div>
          </div>
        </RouteFocusModal.Footer>
      </KeyboundForm>
    </RouteFocusModal.Form>
  )
}
