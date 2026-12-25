import { ExclamationCircle } from "@medusajs/icons"
import { FetchError } from "@medusajs/js-sdk"
import { Text } from "@medusajs/ui"
import { useState } from "react"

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

/**
 * Pagly: money over what an order owes is asked about before it goes. The
 * server says the question and what the yes is said with, good for that press only.
 */
export const useExtraRefund = (press: string) => {
  const [asked, setAsked] = useState<Question>()

  return {
    question: asked?.press === press ? asked : undefined,
    /** Keeps the question of a refused press. False for any other refusal. */
    ask: (error: Error) => {
      const { code, body, message } = error as FetchError
      const { confirm } = Object(body?.[ASKED_IN[code ?? ""]])
      const asks = typeof confirm === "string" && !!confirm

      setAsked(asks ? { press, message, confirm } : undefined)
      return asks
    },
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
