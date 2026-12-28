type Quiet = { no_notification?: boolean | null }

/**
 * Pagly: whether a change to an order starts by telling the customer: yes,
 * unless the order, or the return being received, says not to. The fulfillment
 * form starts the same way.
 */
export const tellsCustomer = (
  ...sources: (object | null | undefined)[]
): boolean => !sources.some((source) => (source as Quiet)?.no_notification)
