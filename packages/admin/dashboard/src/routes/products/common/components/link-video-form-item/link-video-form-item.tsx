import { Button, Hint, Input, Label } from "@medusajs/ui"
import { KeyboardEvent, useId, useState } from "react"
import { useTranslation } from "react-i18next"

import { linkedVideoFromLink } from "../../linked-video"

type LinkedMedia = {
  id: string
  url: string
  isThumbnail: boolean
  file: null
}

/**
 * Pagly: a public YouTube or Vimeo video, pasted beside the uploads, joins a
 * product's photos in the one form the store keeps (pagly-app row 8). A
 * private video, a playlist or another site is refused with why. pagly-app
 * keeps a picture of the video once the product is saved.
 */
export const LinkVideoFormItem = ({
  append,
}: {
  append: (value: LinkedMedia) => void
}) => {
  const { t } = useTranslation()
  const id = useId()
  const [link, setLink] = useState("")
  const [refused, setRefused] = useState(false)

  const add = () => {
    const video = linkedVideoFromLink(link)

    if (!video) {
      setRefused(true)
      return
    }

    append({
      id: Math.random().toString(36).substring(7),
      url: video.url,
      isThumbnail: false,
      file: null,
    })
    setLink("")
    setRefused(false)
  }

  // Enter adds the link instead of saving the form.
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault()
      add()
    }
  }

  return (
    <div className="flex flex-col gap-y-2">
      <Label htmlFor={id} size="small" weight="plus">
        {t("products.media.videoLinkLabel")}
      </Label>
      <Hint>{t("products.media.videoLinkHint")}</Hint>
      <div className="flex items-center gap-x-2">
        <Input
          id={id}
          type="url"
          inputMode="url"
          size="small"
          value={link}
          aria-invalid={refused}
          aria-describedby={refused ? `${id}-refused` : undefined}
          onChange={(event) => {
            setLink(event.target.value)
            setRefused(false)
          }}
          onKeyDown={onKeyDown}
          className="flex-1"
        />
        <Button
          type="button"
          variant="secondary"
          size="small"
          onClick={add}
          disabled={!link.trim()}
        >
          {t("products.media.videoLinkAdd")}
        </Button>
      </div>
      {refused && (
        <Hint id={`${id}-refused`} variant="error">
          {t("products.media.videoLinkInvalid")}
        </Hint>
      )}
    </div>
  )
}
