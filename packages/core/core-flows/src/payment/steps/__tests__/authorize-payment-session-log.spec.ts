import { MedusaContainer } from "@medusajs/framework"
import { asValue, createContainer } from "@medusajs/framework/awilix"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import {
  createWorkflow,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { authorizePaymentSessionStep } from "../authorize-payment-session"

/**
 * Pagly: a card the bank declines is a normal outcome, so
 * `authorizePaymentSessionStep` logs it as a warning. Anything else that
 * leaves a session unpaid stays an error.
 */

const ID = "payses_1"

const authorize = createWorkflow(
  "authorize-payment-session-log",
  (input: { id: string }) =>
    new WorkflowResponse(authorizePaymentSessionStep(input))
)

type Session = { id: string; status: string; data: Record<string, unknown> }

/** Runs the step on a session whose provider answers `answer`, or throws it. */
const run = async (
  answer: Pick<Session, "status" | "data"> | Error,
  before: Pick<Session, "status" | "data"> = { status: "pending", data: {} },
  unreadable = false
) => {
  const session: Session = { id: ID, ...before }
  const logger = { error: jest.fn(), warn: jest.fn() }
  const container = createContainer() as unknown as MedusaContainer
  container.register({
    [ContainerRegistrationKeys.LOGGER]: asValue(logger),
    [Modules.PAYMENT]: asValue({
      // As the payment module: the answer is kept, and then the error thrown.
      authorizePaymentSession: async () => {
        if (answer instanceof Error) {
          throw answer
        }
        Object.assign(session, answer)
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `Session: ${ID} was not authorized with the provider.`
        )
      },
      retrievePaymentSession: async () => {
        if (unreadable) {
          throw new Error("no database")
        }
        return session
      },
    }),
  })
  const { errors } = await authorize(container).run({
    input: { id: ID },
    throwOnError: false,
  })
  return {
    logger,
    message: errors[0]?.error?.message,
    type: errors[0]?.error?.type,
  }
}

const said = (pagly_status: string, decline_code?: string) => ({
  status: "error",
  data: { payment_id: "pay_1", pagly_status, decline_code },
})

describe("authorizePaymentSessionStep's log (Pagly)", () => {
  it.each(["51", "05", "54", "N7", "61"])(
    "warns about a card the bank declined (%s), and refuses the charge as before",
    async (code) => {
      const { logger, message, type } = await run(said("DECLINED", code))

      expect(logger.error).not.toHaveBeenCalled()
      expect(logger.warn.mock.calls).toEqual([
        [`Payment session ${ID} was declined by the card's bank`],
      ])
      expect({ message, type }).toEqual({
        message: `Session: ${ID} was not authorized with the provider.`,
        type: MedusaError.Types.NOT_ALLOWED,
      })
    }
  )

  it.each([
    [
      "the store isn't set up at the acquirer",
      said("DECLINED", "resource_not_found"),
    ],
    ["the bank doesn't know the store", said("DECLINED", "03")],
    ["the store's terminal can't take it", said("DECLINED", "58")],
    ["the bank doesn't answer", said("DECLINED", "91")],
    ["the acquirer is down", said("DECLINED", "96")],
    ["Pagly undid an approval", said("DECLINED", "00")],
    ["the acquirer's answer can't be read", said("DECLINED", "HTTP_400")],
    ["the reason isn't said", said("DECLINED")],
    ["the charge failed", said("FAILED", "acquirer_route_not_found")],
    [
      "it was refused before the charge",
      {
        status: "error",
        data: { status: "failed", error_code: "invalid_state" },
      },
    ],
    ["another provider doesn't say why", { status: "error", data: {} }],
  ])("keeps the error when %s", async (_name, answer) => {
    const { logger } = await run(answer)

    expect(logger.warn).not.toHaveBeenCalled()
    expect(logger.error.mock.calls).toEqual([
      [
        `Error was thrown trying to authorize payment session - ${ID} - Error: Session: ${ID} was not authorized with the provider.`,
      ],
    ])
  })

  it("keeps the error when the provider breaks on a session declined before", async () => {
    const { logger } = await run(
      new Error("payments-api: no answer"),
      said("DECLINED", "51")
    )

    expect(logger.warn).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledWith(
      `Error was thrown trying to authorize payment session - ${ID} - Error: payments-api: no answer`
    )
  })

  it("keeps the error, and what was thrown, when the session can't be read", async () => {
    const { logger, message } = await run(
      said("DECLINED", "51"),
      undefined,
      true
    )

    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(message).toBe(`Session: ${ID} was not authorized with the provider.`)
  })
})
