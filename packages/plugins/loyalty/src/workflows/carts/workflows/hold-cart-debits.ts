import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { IStoreCreditModuleService, PluginModule } from "../../../types";

/**
 * Input to hold a cart's debits for a charge with no final answer.
 */
export interface HoldCartDebitsWorkflowInput {
  /**
   * The ID of the cart whose debits are held.
   */
  cart_id: string;
  /**
   * The ID of the payment session whose charge has no final answer yet.
   */
  payment_session_id: string;
}

/**
 * Pagly: holds the cart's live debits for `payment_session_id`.
 */
export const holdCartDebitsStep = createStep(
  "hold-cart-debits",
  async function (input: HoldCartDebitsWorkflowInput, { container }) {
    const storeCredit = container.resolve(
      PluginModule.STORE_CREDIT
    ) as IStoreCreditModuleService;

    return new StepResponse(
      await storeCredit.holdCartDebits(input.cart_id, input.payment_session_id)
    );
  }
);

/**
 * Holds a cart's gift card and store credit debits for a charge that has no
 * final answer yet (it timed out, a 3DS is owed). Returns the IDs held.
 *
 * @example
 * const { result } = await holdCartDebitsWorkflow(container).run({
 *   input: { cart_id: "cart_123", payment_session_id: "payses_123" },
 * })
 *
 * @summary
 *
 * Hold a cart's debits for a charge with no final answer.
 */
export const holdCartDebitsWorkflow = createWorkflow(
  "hold-cart-debits",
  function (input: HoldCartDebitsWorkflowInput) {
    return new WorkflowResponse(holdCartDebitsStep(input));
  }
);
