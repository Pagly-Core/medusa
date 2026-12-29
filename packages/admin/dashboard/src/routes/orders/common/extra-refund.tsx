import { ExclamationCircle } from "@medusajs/icons"
import { FetchError } from "@medusajs/js-sdk"
import { AdminOrder } from "@medusajs/types"
import { Text, toast } from "@medusajs/ui"
import { useContext, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { UNSAFE_DataRouterContext, useLocation } from "react-router-dom"

import { useRouteModal } from "../../../components/modals"
import { readOrderRefunds } from "../../../hooks/api"
import { formatCurrency } from "../../../lib/format-currency"
import { getPaymentLeft } from "../../../lib/order-cancel"
import { readGives } from "../../../lib/order-money"
import { orderNumber } from "../../../lib/order-number"
import { getPaymentsFromOrder } from "../../../lib/orders"
import { queryClient } from "../../../lib/query-client"
import {
  forgetRefund,
  isSamePress,
  keepRefund,
  newRefundKey,
  RefundPress,
  SentRefund,
  sentRefundOf,
  unknownRefunds,
} from "../../../lib/refund-keys"
import { isUnheard } from "./unheard"

/** Where each answer that asks keeps what the yes is said with. */
const ASKED_IN: Record<string, string> = {
  refund_is_extra: "extra",
  order_changed: "given",
}

const WORDS = {
  refund: {
    success: "orders.payment.refundPaymentSuccess",
    madeOnce: "orders.payment.madeOnce",
    answerLost: "orders.payment.answerLost",
    stillGoing: "orders.payment.stillGoing",
    wasMade: "orders.payment.wasMade",
    wasMadeNothingLeft: "orders.payment.wasMadeNothingLeft",
    wasNotMade: "orders.payment.wasNotMade",
    readFailed: "orders.payment.readFailed",
    nothingGiven: "orders.refundClosed.notRefunded",
  },
  credit_line: {
    success: "orders.creditLines.createCreditLineSuccess",
    madeOnce: "orders.creditLines.madeOnce",
    answerLost: "orders.creditLines.answerLost",
    stillGoing: "orders.creditLines.stillGoing",
    wasMade: "orders.creditLines.wasMade",
    wasMadeNothingLeft: "orders.creditLines.wasMade",
    wasNotMade: "orders.creditLines.wasNotMade",
    readFailed: "orders.creditLines.readFailed",
    nothingGiven: "orders.refundClosed.notGiven",
  },
} as const

type Question = {
  /** What was pressed, so another amount, payment or kind isn't answered by it. */
  press: RefundPress
  message: string
  confirm: string
}

/** The same one is with the payment provider right now. */
const isStillGoing = ({ status }: FetchError) => status === 409

/** The server broke or the line did, and nothing in the answer says more. */
const saysNothing = ({ status, body, code }: FetchError) =>
  !status || !body?.message || code === "unknown_error"

const questionOf = (
  { code, body, message }: FetchError,
  press: RefundPress
): Question | undefined => {
  const { confirm } = Object(body?.[ASKED_IN[code ?? ""]])

  return typeof confirm === "string" && confirm
    ? { press, message, confirm }
    : undefined
}

type Found = "made" | "going" | "absent"

/** How long one that isn't on the order can still be on its way to it. */
const ON_ITS_WAY_MS = 2 * 60 * 1000

type SentBefore = {
  id: string
  idempotency_key?: string | null
  status?: string | null
}

/**
 * What became of refunds nobody heard the answer of, from the order as the
 * server has it now, and what is left of each one's payment. One that went and
 * the order doesn't count yet is still going, and so is one it doesn't have
 * while the first press can still arrive.
 */
const lookUp = async (
  order: AdminOrder,
  unknown: SentRefund[]
): Promise<{ sent: SentRefund; found: Found; left?: number }[]> => {
  const [{ order: now, changes }, gives] = await Promise.all([
    readOrderRefunds(order.id, {
      withCreditLines: unknown.some(({ kind }) => kind === "credit_line"),
    }),
    readGives(order.id),
  ])
  const payments = getPaymentsFromOrder(now)
  const booked = new Set(now.transactions?.map((one) => one.reference_id))
  const notThere = ({ at }: SentRefund): Found =>
    Date.now() - at < ON_ITS_WAY_MS ? "going" : "absent"

  return unknown.map((sent) => {
    if (sent.kind === "credit_line") {
      const isMade = changes.some(
        ({ status, metadata }) =>
          status === "confirmed" && metadata?.idempotency_key === sent.key
      )
      return { sent, found: isMade ? "made" : notThere(sent) }
    }

    const payment = payments.find(({ id }) => id === sent.payment_id)
    // The store's plugin keeps here the key a refund with no answer went by,
    // when it was asked for again with another one from somewhere else.
    const { metadata } = Object(payment) as {
      metadata?: Record<string, unknown> | null
    }
    const { [sent.key]: key = sent.key } = Object(metadata?.pagly_sent_as)
    const refund = (payment?.refunds as SentBefore[] | undefined)?.find(
      ({ idempotency_key }) => idempotency_key === key
    )

    return {
      sent,
      found: !refund
        ? notThere(sent)
        : refund.status === "pending" || !booked.has(refund.id)
        ? "going"
        : "made",
      left: payment && Math.max(getPaymentLeft(payment, gives), 0),
    }
  })
}

/**
 * Pagly: gives money back from an order's form, one press at a time, and says
 * what came of it even if the form was closed meanwhile. Money over what the
 * order owes is asked about before it goes: the server says the question and
 * what the yes is said with, good for that press only.
 *
 * Each press goes with a key, kept until it is confirmed: pressing the same
 * again, after a lost answer, a refusal or a reload, is the same refund, and
 * the server gives it once. Another amount, payment or kind is another refund,
 * and isn't sent while nobody knows what came of the last one: the order is
 * read first, and the press only says what it found.
 */
export const useExtraRefund = (
  order: AdminOrder,
  press: RefundPress
) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const [asked, setAsked] = useState<Question>()
  const question = asked && isSamePress(asked.press, press) ? asked : undefined
  const [notices, setNotices] = useState<string[]>([])
  const [isReading, setIsReading] = useState(false)

  const isSending = useRef(false)
  // The router itself: its hooks say that the form was left only once the next page is drawn.
  const router = useContext(UNSAFE_DataRouterContext)?.router
  const { key } = useLocation()
  const drawnAt = useRef(key)
  drawnAt.current = key
  /** What the form says now; undefined once it is closed. */
  const shown = useRef<RefundPress>()
  const { kind, payment_id, amount } = press
  useEffect(() => {
    shown.current = { kind, payment_id, amount }
    return () => {
      shown.current = undefined
    }
  }, [kind, payment_id, amount])

  const money = (value: number) => formatCurrency(value, order.currency_code)

  /** What a refund nobody heard the answer of turned out to be. */
  const say = ({ sent, found, left }: Awaited<ReturnType<typeof lookUp>>[0]) => {
    const words = WORDS[sent.kind]

    return t(
      found === "going"
        ? words.stillGoing
        : found === "absent"
        ? words.wasNotMade
        : left === 0
        ? words.wasMadeNothingLeft
        : words.wasMade,
      {
        amount: money(sent.amount),
        left: left === undefined ? undefined : money(left),
      }
    )
  }

  /** Whether the press has to wait for the form to say what came of others. */
  const hasToRead = async () => {
    const unknown = unknownRefunds(order.id, press)
    if (!unknown.length) {
      return false
    }

    setIsReading(true)
    try {
      const found = await lookUp(order, unknown)
      for (const { sent, found: came } of found) {
        if (came === "made") {
          forgetRefund(order.id, sent)
        } else if (came === "absent") {
          keepRefund(order.id, { ...sent, unknown: false })
        }
      }
      setNotices(found.map(say))
      queryClient.invalidateQueries({ queryKey: ["orders", "detail"] })
    } catch {
      toast.error(t(WORDS[kind].readFailed))
    } finally {
      setIsReading(false)
    }
    return true
  }

  const send = async (
    give: (sent: {
      confirm?: string
      idempotency_key: string
    }) => Promise<unknown>
  ) => {
    if (isSending.current) {
      return
    }
    isSending.current = true
    setNotices([])

    if (await hasToRead()) {
      isSending.current = false
      return
    }

    const words = WORDS[kind]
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

    const before = sentRefundOf(order.id, press)
    const sent: SentRefund = {
      ...press,
      key: before?.key ?? newRefundKey(),
      at: Date.now(),
      unknown: true,
    }
    // Before it goes: the page may be gone when the answer comes.
    keepRefund(order.id, sent)

    try {
      await give({ confirm: question?.confirm, idempotency_key: sent.key })
    } catch (e) {
      const error = e as FetchError
      const asks = questionOf(error, press)
      const isShown =
        !isClosed() && !!shown.current && isSamePress(shown.current, press)
      isSending.current = false

      // A yes nobody heard the end of is said again: the server knows whether it went.
      if (!isUnheard(error) && !isStillGoing(error)) {
        setAsked(asks)
      }
      keepRefund(order.id, {
        ...sent,
        unknown:
          isUnheard(error) ||
          isStillGoing(error) ||
          // Somebody else's turn, maybe the first one's own: nothing was looked at.
          (error.code === "order_busy" && !!before?.unknown),
      })
      if (asks && isClosed()) {
        toast.warning(t(words.nothingGiven, { order: number }), {
          description: t("orders.refundClosed.unconfirmed"),
        })
      } else if (!asks || !isShown) {
        toast.error(
          isStillGoing(error)
            ? t(words.stillGoing, { amount: money(sent.amount) })
            : isUnheard(error) && saysNothing(error)
            ? t(words.answerLost, { amount: money(sent.amount) })
            : error.message,
          ...ofOrder()
        )
      }
      // What it owes may have changed.
      queryClient.invalidateQueries({ queryKey: ["orders", "detail"] })
      return
    }

    forgetRefund(order.id, sent)
    toast.success(
      t(before?.unknown ? words.madeOnce : words.success, {
        amount: money(sent.amount),
      }),
      ...ofOrder()
    )
    // Nothing else is sent while the form closes.
    if (!isClosed()) {
      handleSuccess()
    }
  }

  return {
    question,
    /** What came of refunds whose answer was lost, said in place of sending another. */
    notices,
    isReading,
    /** The same press again, whose answer was lost: the server knows whether it went. */
    isAgain: !!sentRefundOf(order.id, press)?.unknown,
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
