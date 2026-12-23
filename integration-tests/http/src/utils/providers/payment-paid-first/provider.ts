import {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"
import {
  AbstractPaymentProvider,
  MathBN,
  PaymentActions,
  PaymentSessionStatus,
} from "@medusajs/framework/utils"

/** What the provider holds for one payment session. */
export type HeldMoney = {
  amount: number
  status: keyof typeof STATUS
  refunded: number
  unreachable?: boolean
}

/**
 * The status the provider answers for each state, as Pagly's does. A captured
 * payment that was refunded: statusOf.
 */
const STATUS = {
  open: PaymentSessionStatus.PENDING,
  expired: PaymentSessionStatus.CANCELED,
  requires_action: PaymentSessionStatus.REQUIRES_MORE,
  pending: PaymentSessionStatus.PENDING,
  declined: PaymentSessionStatus.ERROR,
  authorized: PaymentSessionStatus.AUTHORIZED,
  captured: PaymentSessionStatus.CAPTURED,
  canceled: PaymentSessionStatus.CANCELED,
}

/**
 * Each payment session's money, by session id. On globalThis, so a spec reads
 * and changes the same map the app's compiled provider does.
 */
export const heldMoney: Map<string, HeldMoney> = ((
  globalThis as any
).__paidFirstMoney ??= new Map())

/**
 * A test provider the shopper pays on its own page, before the store
 * completes the cart. A spec pays by changing `heldMoney`.
 */
export class PaidFirstPaymentProvider extends AbstractPaymentProvider {
  static identifier = "paid-first"

  constructor(cradle: Record<string, unknown>, config = {}) {
    // @ts-ignore - AbstractPaymentProvider has protected constructor
    super(cradle, config)
  }

  private held(data?: Record<string, unknown>): HeldMoney {
    const held = heldMoney.get(data?.session_id as string)
    if (!held || held.unreachable) {
      throw new Error("paid-first: no answer")
    }
    return held
  }

  private statusOf(held: HeldMoney): PaymentSessionStatus {
    // Refunded in full, nothing is held. In part, it waits for a person.
    if (held.refunded) {
      return held.refunded >= held.amount
        ? PaymentSessionStatus.ERROR
        : PaymentSessionStatus.PENDING
    }
    return STATUS[held.status]
  }

  async initiatePayment(
    input: InitiatePaymentInput
  ): Promise<InitiatePaymentOutput> {
    const id = input.data?.session_id as string
    heldMoney.set(id, {
      amount: MathBN.convert(input.amount).toNumber(),
      status: "open",
      refunded: 0,
    })
    return { id, data: { session_id: id } }
  }

  async authorizePayment(
    input: AuthorizePaymentInput
  ): Promise<AuthorizePaymentOutput> {
    const held = this.held(input.data)
    return {
      data: input.data,
      // Nothing to charge yet: the shopper has to pay first.
      status:
        held.status === "open"
          ? PaymentSessionStatus.REQUIRES_MORE
          : this.statusOf(held),
    }
  }

  async getPaymentStatus(
    input: GetPaymentStatusInput
  ): Promise<GetPaymentStatusOutput> {
    return { data: input.data, status: this.statusOf(this.held(input.data)) }
  }

  async capturePayment(
    input: CapturePaymentInput
  ): Promise<CapturePaymentOutput> {
    this.held(input.data).status = "captured"
    return { data: input.data }
  }

  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const held = this.held(input.data)
    const refunded = held.refunded + MathBN.convert(input.amount).toNumber()
    if (held.status !== "captured" || refunded > held.amount) {
      throw new Error("paid-first: nothing left to refund")
    }
    held.refunded = refunded
    return { data: input.data }
  }

  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    const held = this.held(input.data)
    if (held.status === "captured") {
      throw new Error(
        "paid-first: a captured payment is refunded, not canceled"
      )
    }
    held.status = "canceled"
    return { data: input.data }
  }

  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    return { data: input.data }
  }

  async retrievePayment(
    input: RetrievePaymentInput
  ): Promise<RetrievePaymentOutput> {
    return { data: input.data }
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    return { data: input.data }
  }

  async getWebhookActionAndData(
    payload: ProviderWebhookPayload["payload"]
  ): Promise<WebhookActionResult> {
    const { session_id } = payload.data as { session_id: string }
    const held = this.held({ session_id })
    return {
      action:
        held.status === "captured"
          ? PaymentActions.SUCCESSFUL
          : PaymentActions.AUTHORIZED,
      data: { session_id, amount: held.amount },
    }
  }
}

export default PaidFirstPaymentProvider
