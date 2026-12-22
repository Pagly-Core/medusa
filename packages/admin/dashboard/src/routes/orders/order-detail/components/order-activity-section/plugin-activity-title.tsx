import { PartBoundary } from "../../../../../components/utilities/part-boundary"
import type { OrderActivityTitle } from "../../../../../lib/order-activity"

/**
 * Pagly: a plugin's title in an order's Actividad (`__paglyOrderActivity`).
 * It is the plugin's code, so one that throws leaves its line out instead of
 * taking the order page down.
 */
export const PluginActivityTitle = ({
  Title,
  previous,
  next,
}: {
  Title: OrderActivityTitle
  previous: unknown
  next: unknown
}) => (
  <PartBoundary>
    <Title previous={previous} next={next} />
  </PartBoundary>
)
