import { Component, Suspense, type PropsWithChildren, type ReactNode } from "react"

type PartBoundaryProps = PropsWithChildren<{
  /** Drawn in the part's place once it breaks; nothing by default. */
  fallback?: ReactNode
  /** Drawn while a part that loads on demand (`lazy`) arrives; nothing by default. */
  loading?: ReactNode
  onError?: () => void
}>

/**
 * Pagly: around a plugin's part. One that throws gives way to `fallback`, and
 * one that isn't loaded yet to `loading`: the page around it stays.
 */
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
    const { children, fallback = null, loading = null } = this.props

    return this.state.failed ? (
      fallback
    ) : (
      <Suspense fallback={loading}>{children}</Suspense>
    )
  }
}
