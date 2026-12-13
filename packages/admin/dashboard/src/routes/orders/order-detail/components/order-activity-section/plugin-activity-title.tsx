import { Component, type ReactNode } from "react"

import type { OrderActivityTitle } from "../../../../../lib/order-activity"

/** Draws nothing once its children throw: a plugin's line left out, the page kept. */
class LeaveOut extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}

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
  <LeaveOut>
    <Title previous={previous} next={next} />
  </LeaveOut>
)
