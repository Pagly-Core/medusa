import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { cloneCartGiftCardsToOrderWorkflow } from "../orders/workflows/link-gift-cards-to-order"

/**
 * Once the order is created, the cart's gift cards are linked to it. When the
 * completion fails after that, the undo dismisses exactly the links made.
 *
 * Pagly: the undo dismisses the links. It used to cancel the sub-workflow with
 * the completion's transaction id, which isn't the sub-workflow's: the cancel
 * threw and the links stayed.
 */
;(completeCartWorkflow.hooks as any).orderCreated(
  async (data: { order_id: string; cart_id: string }, stepContext) => {
    const { container, ...sharedContext } = stepContext
    const { order_id, cart_id } = data

    const { result } = await cloneCartGiftCardsToOrderWorkflow.run({
      input: {
        order_id: order_id,
        cart_id: cart_id,
      },
      container,
      context: { ...sharedContext, preventReleaseEvents: true },
    })

    const links = Array.isArray(result) ? result : []

    return new StepResponse(result, links)
  },
  async (links, { container }) => {
    if (!Array.isArray(links) || !links.length) {
      return
    }

    await container.resolve(ContainerRegistrationKeys.LINK).dismiss(links)
  }
)
