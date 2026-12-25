/**
 * The details to close a return.
 */
export interface CloseReturnWorkflowInput {
  /**
   * The ID of the return to close.
   */
  return_id: string
  /**
   * Whether to notify the customer that the return was closed.
   */
  no_notification?: boolean
  /**
   * The ID of the user that's closing the return.
   */
  closed_by?: string
}
