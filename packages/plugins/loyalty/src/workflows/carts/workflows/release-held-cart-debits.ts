import {
  acquireLockStep,
  releaseLockStep,
} from "@medusajs/medusa/core-flows";
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { IStoreCreditModuleService, PluginModule } from "../../../types";

/**
 * Input to give back the debits a cart held for a charge.
 */
export interface ReleaseHeldCartDebitsWorkflowInput {
  /**
   * The ID of the cart whose debits are held.
   */
  cart_id: string;
  /**
   * The ID of the payment session whose charge got its final not-paid answer.
   */
  payment_session_id: string;
}

/**
 * Pagly: releases the cart's debits held for `payment_session_id`, unless the
 * cart was placed (an order's parts are the order's). Read under the cart's
 * lock, the one its completion holds, so a release never races a completion
 * that is placing the order with them.
 */
export const releaseHeldDebitsUnlessPlacedStep = createStep(
  "release-held-debits-unless-placed",
  async function (input: ReleaseHeldCartDebitsWorkflowInput, { container }) {
    const query = container.resolve(ContainerRegistrationKeys.QUERY);
    const {
      data: [cart],
    } = await query.graph({
      entity: "cart",
      fields: ["id", "completed_at"],
      filters: { id: input.cart_id },
    });
    if (!cart || cart.completed_at) {
      return new StepResponse([] as string[]);
    }
    const { data: placed } = await query.graph({
      entity: "order_cart",
      fields: ["order_id"],
      filters: { cart_id: input.cart_id },
    });
    if (placed.length) {
      return new StepResponse([] as string[]);
    }

    const storeCredit = container.resolve(
      PluginModule.STORE_CREDIT
    ) as IStoreCreditModuleService;

    return new StepResponse(
      await storeCredit.releaseCartDebits(input.cart_id, undefined, {
        heldFor: input.payment_session_id,
      })
    );
  }
);

/**
 * Gives back the gift card and store credit debits a cart held for a charge
 * that had no final answer (`holdCartDebits`), once the provider's answer is
 * a final failure (failed, canceled, expired). Nothing is released for a cart
 * that was placed. Returns the IDs released.
 *
 * @example
 * const { result } = await releaseHeldCartDebitsWorkflow(container).run({
 *   input: { cart_id: "cart_123", payment_session_id: "payses_123" },
 * })
 *
 * @summary
 *
 * Give back a cart's debits held for a charge that failed.
 */
export const releaseHeldCartDebitsWorkflow = createWorkflow(
  "release-held-cart-debits",
  function (input: ReleaseHeldCartDebitsWorkflowInput) {
    acquireLockStep({ key: input.cart_id, timeout: 5, ttl: 30 });
    const released = releaseHeldDebitsUnlessPlacedStep(input);
    releaseLockStep({ key: input.cart_id });

    return new WorkflowResponse(released);
  }
);
