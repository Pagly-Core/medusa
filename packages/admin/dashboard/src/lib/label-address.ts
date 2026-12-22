import type { AdminFulfillmentLabel } from "@medusajs/types"

/**
 * Pagly: where a shipment's label opens, or null when it has nothing to
 * print. A carrier's own link is whole; a label the backend keeps (Correo,
 * DAC) is stored by its path ("/admin/…"), which opens at the backend's
 * address, as the SDK reads it. Never at another host ("//host", "/\host").
 */
export const labelAddress = (
  url: string | null | undefined,
  backendUrl: string | undefined
): string | null => {
  try {
    if (!url?.startsWith("/")) {
      const whole = new URL(url ?? "")
      return /^https?:$/.test(whole.protocol) ? url! : null
    }
    const backend = new URL(backendUrl || "/", window.location.origin)
    const own = new URL(url, backend.origin)
    if (own.origin !== backend.origin || /^\/[/\\]/.test(url)) {
      return null
    }
    const base = backend.pathname.replace(/\/+$/, "")
    return `${backend.origin}${base}${own.pathname}${own.search}${own.hash}`
  } catch {
    return null
  }
}

/** The labels with something to print, each with the whole address it opens at. */
export const printableLabels = (
  labels: AdminFulfillmentLabel[],
  backendUrl: string | undefined
): AdminFulfillmentLabel[] =>
  labels.flatMap((label) => {
    const label_url = labelAddress(label.label_url, backendUrl)
    return label_url ? [{ ...label, label_url }] : []
  })
