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
 * Pagly: releases the cart's debits still held for `payment_session_id`, even
 * when the cart was placed. A held debit is never an order's part: the
 * completion that places the order reuses a held debit only by unholding it
 * (`reuseCartDebitsStep`), so one still held is a part the order didn't take
 * (a retry asked for another amount), and only its charge's answer frees it.
 * Unheld debits, the order's included, are never touched (`heldFor`). Run
 * under the cart's lock, the one its completion holds, so a release never
 * races a completion that is reusing them.
 */
export const releaseHeldDebitsStep = createStep(
  "release-held-debits",
  async function (input: ReleaseHeldCartDebitsWorkflowInput, { container }) {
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
 * a final failure (failed, canceled, expired), whether or not a retry placed
 * the cart meanwhile: the order's parts are never held. Returns the IDs
 * released.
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
    const released = releaseHeldDebitsStep(input);
    releaseLockStep({ key: input.cart_id });

    return new WorkflowResponse(released);
  }
);
