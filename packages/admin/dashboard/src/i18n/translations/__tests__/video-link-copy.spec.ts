import { describe, expect, test } from "vitest"

import en from "../en.json"
import es from "../es.json"

/**
 * Pagly: the field that adds a YouTube or Vimeo video to a product's photos
 * speaks plainly in both languages: what to paste, the button and why a link
 * is refused.
 */
const media = (copy: unknown) =>
  (copy as { products: { media: Record<string, unknown> } }).products.media

describe("product video link copy", () => {
  test("Spanish names the field, its button and the refusal in sentence case", () => {
    expect(media(es)).toMatchObject({
      videoLinkLabel: "Video de YouTube o Vimeo",
      videoLinkHint: "Pegá el enlace de un video público.",
      videoLinkAdd: "Agregar video",
      videoLinkInvalid: "Ese enlace no es de un video público de YouTube o Vimeo.",
    })
  })

  test("English has the same keys", () => {
    expect(media(en)).toMatchObject({
      videoLinkLabel: "YouTube or Vimeo video",
      videoLinkHint: "Paste the link to a public video.",
      videoLinkAdd: "Add video",
      videoLinkInvalid: "That link isn't to a public YouTube or Vimeo video.",
    })
  })
})
