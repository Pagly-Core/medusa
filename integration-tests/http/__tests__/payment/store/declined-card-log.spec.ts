import { authorizePaymentSessionStep } from "@medusajs/core-flows"
import {
  createWorkflow,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/utils"

jest.setTimeout(100000)

const authorize = createWorkflow(
  "declined-card-log",
  (input: { id: string }) =>
    new WorkflowResponse(authorizePaymentSessionStep(input))
)

/**
 * Pagly: a card the bank declines is logged as a warning, read from the answer
 * the payment module keeps on the session before it refuses the charge.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    let answer: { status: string; data: Record<string, unknown> } | Error

    /** Charges a new session, whose provider answers `answer`. */
    const charge = async (id?: string) => {
      const container = getContainer()
      const payment = container.resolve(Modules.PAYMENT)
      const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
      jest
        .spyOn((payment as any).paymentProviderService_, "authorizePayment")
        .mockImplementation(async () => {
          if (answer instanceof Error) {
            throw answer
          }
          return answer
        })
      const error = jest.spyOn(logger, "error").mockImplementation(() => {})
      const warn = jest.spyOn(logger, "warn").mockImplementation(() => {})

      if (!id) {
        const collection = await payment.createPaymentCollections({
          currency_code: "usd",
          amount: 100,
        })
        id = (
          await payment.createPaymentSession(collection.id, {
            provider_id: "pp_system_default",
            currency_code: "usd",
            amount: 100,
            data: {},
          })
        ).id
      }
      const { errors } = await authorize(container).run({
        input: { id },
        throwOnError: false,
      })
      // Only this session's lines: the search module logs on its own too.
      const linesOf = (spy: jest.SpyInstance) =>
        spy.mock.calls
          .map(([line]) => String(line))
          .filter((line) => line.includes(id!))
      const logged = {
        id,
        message: errors[0]?.error?.message,
        errors: linesOf(error),
        warnings: linesOf(warn),
      }
      error.mockRestore()
      warn.mockRestore()
      return logged
    }

    const said = (pagly_status: string, decline_code: string) => ({
      status: "error",
      data: { payment_id: "pay_1", pagly_status, decline_code },
    })

    afterEach(() => jest.restoreAllMocks())

    it("warns about a card the bank declined, and refuses the charge", async () => {
      answer = said("DECLINED", "51")
      const { id, message, errors, warnings } = await charge()

      expect(errors).toEqual([])
      expect(warnings).toEqual([
        `Payment session ${id} was declined by the card's bank`,
      ])
      expect(message).toBe(
        `Session: ${id} was not authorized with the provider.`
      )
    })

    it("keeps the error when the charge failed, and when the provider breaks after a decline", async () => {
      answer = said("FAILED", "acquirer_route_not_found")
      const failed = await charge()
      expect(failed.errors).toEqual([
        `Error was thrown trying to authorize payment session - ${failed.id} - Error: Session: ${failed.id} was not authorized with the provider.`,
      ])

      answer = said("DECLINED", "51")
      const { id } = await charge()
      answer = new Error("no answer")
      const broken = await charge(id)
      expect(broken.errors).toEqual([
        `Error was thrown trying to authorize payment session - ${id} - Error: no answer`,
      ])
    })
  },
})
