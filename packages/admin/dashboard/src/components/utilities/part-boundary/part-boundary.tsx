import { Component, type PropsWithChildren, type ReactNode } from "react"

type PartBoundaryProps = PropsWithChildren<{
  /** Drawn in the part's place once it breaks; nothing by default. */
  fallback?: ReactNode
  onError?: () => void
}>

/** Pagly: around a plugin's part. One that throws gives way to `fallback`, and the page stays. */
export class PartBoundary extends Component<
  PartBoundaryProps,
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch() {
    this.props.onError?.()
  }

  render() {
    return this.state.failed ? this.props.fallback ?? null : this.props.children
  }
}
