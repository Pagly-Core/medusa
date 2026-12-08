import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk";

export interface ReleaseHeldCartDebitsWorkflowInput {
  cart_id: string;
  payment_session_id: string;
}

/** Stub for the tests first (held parts, Pagly-Core/medusa#140 round 3). */
export const releaseHeldCartDebitsWorkflow = createWorkflow(
  "release-held-cart-debits",
  function (_input: ReleaseHeldCartDebitsWorkflowInput) {
    return new WorkflowResponse([] as string[]);
  }
);
