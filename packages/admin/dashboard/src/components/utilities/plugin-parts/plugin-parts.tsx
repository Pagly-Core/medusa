import type { ComponentType, ReactElement } from "react"

import { useExtension } from "../../../providers/extension-provider/use-extension"
import { PartBoundary } from "../part-boundary"

type PluginPartsProps = {
  /** The zone whose parts are drawn, in order. */
  zone: string
  /** What each receives. */
  data: unknown
}

/**
 * Pagly: the parts of a zone, for a plugin's own page to hold those of other
 * plugins. One that breaks is left out.
 */
export const PluginParts = ({ zone, data }: PluginPartsProps): ReactElement => {
  const { getWidgets } = useExtension()
  const parts = getWidgets(zone as never) as ComponentType<{ data: unknown }>[]

  return (
    <>
      {parts.map((Part, index) => (
        <PartBoundary key={index}>
          <Part data={data} />
        </PartBoundary>
      ))}
    </>
  )
}
