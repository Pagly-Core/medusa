import { PlaySolid } from "@medusajs/icons"

import { isVideoUrl } from "../../is-video-url"
import { LINKED_VIDEO_HOST_NAMES, linkedVideoOf } from "../../linked-video"

/**
 * Pagly: one product photo as the admin shows it. A video is drawn as its
 * first frame, silent and still, with a play mark, so the photos list reads
 * at a glance. A linked YouTube or Vimeo video is drawn from the picture the
 * store kept of it (`poster`), or as its provider's name until it has one:
 * nothing is loaded from the provider.
 */
export const ProductMediaPreview = ({
  url,
  poster,
  className,
}: {
  url: string
  /** A linked video's kept picture (`linkedVideoPoster`). */
  poster?: string | null
  className?: string
}) => {
  const linked = linkedVideoOf(url)

  if (linked) {
    return (
      <span className="relative block size-full">
        {poster ? (
          <img src={poster} alt="" className={className} />
        ) : (
          <span className="bg-ui-bg-component text-ui-fg-subtle txt-compact-small-plus flex size-full items-center justify-center">
            {LINKED_VIDEO_HOST_NAMES[linked.host]}
          </span>
        )}
        <PlaySolid
          data-video-mark=""
          className="text-ui-fg-on-color pointer-events-none absolute bottom-1.5 left-1.5 drop-shadow"
        />
      </span>
    )
  }

  if (!isVideoUrl(url)) {
    return <img src={url} alt="" className={className} />
  }

  return (
    <span className="relative block size-full">
      <video
        src={url}
        muted
        playsInline
        preload="metadata"
        aria-hidden="true"
        className={className}
      />
      <PlaySolid
        data-video-mark=""
        className="text-ui-fg-on-color pointer-events-none absolute bottom-1.5 left-1.5 drop-shadow"
      />
    </span>
  )
}
