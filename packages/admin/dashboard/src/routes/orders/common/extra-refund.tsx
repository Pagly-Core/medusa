import { ExclamationCircle } from "@medusajs/icons"
import { FetchError } from "@medusajs/js-sdk"
import { AdminOrder } from "@medusajs/types"
import { Text, toast } from "@medusajs/ui"
import { useContext, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { UNSAFE_DataRouterContext, useLocation } from "react-router-dom"

import { useRouteModal } from "../../../components/modals"
import { orderNumber } from "../../../lib/order-number"
import { queryClient } from "../../../lib/query-client"

/** Where each answer that asks keeps what the yes is said with. */
const ASKED_IN: Record<string, string> = {
  refund_is_extra: "extra",
  order_changed: "given",
}

type Question = {
  /** What was pressed, so another amount, payment or kind isn't answered by it. */
  press: string
  message: string
  confirm: string
}

/** Nobody knows whether it went: the answer got lost, or the server broke. */
export const isUnheard = ({ status }: FetchError) => !status || status >= 500

const questionOf = (
  { code, body, message }: FetchError,
  press: string
): Question | undefined => {
  const { confirm } = Object(body?.[ASKED_IN[code ?? ""]])

  return typeof confirm === "string" && confirm
    ? { press, message, confirm }
    : undefined
}

/**
 * Pagly: gives money back from an order's form, one press at a time, and says
 * what came of it even if the form was closed meanwhile. Money over what the
 * order owes is asked about before it goes: the server says the question and
 * what the yes is said with, good for that press only.
 */
export const useExtraRefund = (order: AdminOrder, press: string) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const [asked, setAsked] = useState<Question>()
  const question = asked?.press === press ? asked : undefined
  const [unheard, setUnheard] = useState<string>()

  const isSending = useRef(false)
  // The router itself: its hooks say that the form was left only once the next page is drawn.
  const router = useContext(UNSAFE_DataRouterContext)?.router
  const { key } = useLocation()
  const drawnAt = useRef(key)
  drawnAt.current = key
  /** What the form says now; undefined once it is closed. */
  const shown = useRef<string>()
  useEffect(() => {
    shown.current = press
    return () => {
      shown.current = undefined
    }
  }, [press])

  const send = async (
    give: (confirm?: string) => Promise<unknown>,
    success: string,
    /** Said in place of a question once the form is closed: nobody can answer it. */
    nothingGiven:
      | "orders.refundClosed.notRefunded"
      | "orders.refundClosed.notGiven"
  ) => {
    if (isSending.current) {
      return
    }
    isSending.current = true

    const number = orderNumber(order) ?? ""
    const isClosed = () =>
      shown.current === undefined ||
      (!!router &&
        (router.state.navigation.state !== "idle" ||
          router.state.location.key !== drawnAt.current))
    // Nothing else says which order it was by then.
    const ofOrder = () =>
      isClosed()
        ? [{ description: t("orders.refundClosed.order", { order: number }) }]
        : []

    try {
      await give(question?.confirm)
    } catch (e) {
      const error = e as FetchError
      const asks = questionOf(error, press)
      const isShown = !isClosed() && shown.current === press
      isSending.current = false

      // A yes nobody heard the end of is said again: the server knows whether it went.
      if (!isUnheard(error)) {
        setAsked(asks)
      }
      setUnheard(isUnheard(error) ? press : undefined)
      if (asks && isClosed()) {
        toast.warning(t(nothingGiven, { order: number }), {
          description: t("orders.refundClosed.unconfirmed"),
        })
      } else if (!asks || !isShown) {
        toast.error(error.message, ...ofOrder())
      }
      // What it owes may have changed.
      queryClient.invalidateQueries({ queryKey: ["orders", "detail"] })
      return
    }

    toast.success(success, ...ofOrder())
    // Nothing else is sent while the form closes.
    if (!isClosed()) {
      handleSuccess()
    }
  }

  return {
    question,
    /** The same press again, whose answer was lost: the server knows whether it went. */
    isAgain: unheard === press,
    send,
  }
}

export const ExtraRefundQuestion = ({ children }: { children: string }) => (
  <div role="alert" className="flex items-start gap-x-2">
    <ExclamationCircle className="text-ui-tag-orange-icon mt-0.5 shrink-0" />
    <Text size="small" className="text-ui-fg-base">
      {children}
    </Text>
  </div>
)
