import { readFileSync } from "fs"
import { fileURLToPath } from "url"
import { describe, expect, it } from "vitest"

import { isVideoUrl } from "../is-video-url"
import { linkedVideoFromLink, linkedVideoOf, linkedVideoPoster } from "../linked-video"

/**
 * Pagly: one list of the links a merchant may paste as a product's video,
 * kept beside the product module's rule (a copy of pagly-app's
 * `liquid.parity.json` `linked_videos`), so the form and the module agree.
 */
const fixtures: {
  accepted: { given: string; host: string; id: string; stored: string }[]
  refused: { given: string; why: string }[]
} = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL(
        "../../../../../../../modules/product/src/utils/__fixtures__/linked-videos.json",
        import.meta.url
      )
    ),
    "utf8"
  )
)

describe("linkedVideoFromLink", () => {
  it("keeps every form of link a merchant may paste in its provider's one form", () => {
    expect(fixtures.accepted.length).toBeGreaterThan(0)

    for (const { given, host, id, stored } of fixtures.accepted) {
      expect(linkedVideoFromLink(given)).toEqual({ host, id, url: stored })
    }
  })

  it("refuses a private video, a playlist, a page that isn't a video and another site", () => {
    expect(fixtures.refused.length).toBeGreaterThan(0)

    for (const { given } of fixtures.refused) {
      expect(linkedVideoFromLink(given)).toBeNull()
    }
  })
})

describe("linkedVideoOf", () => {
  it("knows a kept link, and it is a video", () => {
    for (const { host, id, stored } of fixtures.accepted) {
      expect(linkedVideoOf(stored)).toEqual({ host, id, url: stored })
      expect(isVideoUrl(stored)).toBe(true)
    }
  })

  it("knows nothing else", () => {
    for (const url of [
      "https://cdn.example/a.jpg",
      "https://youtu.be/aqz-KE-bpKQ",
      "https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg",
      "",
      null,
    ]) {
      expect(linkedVideoOf(url)).toBeNull()
    }
  })
})

describe("linkedVideoPoster", () => {
  it("reads the picture the store kept of a linked video", () => {
    expect(
      linkedVideoPoster({
        pagly_poster: { file_id: "file_1", url: "https://cdn.example/poster.jpg" },
      })
    ).toBe("https://cdn.example/poster.jpg")
  })

  it("is none without a kept file on the web", () => {
    for (const metadata of [
      null,
      undefined,
      {},
      { pagly_poster: "https://cdn.example/poster.jpg" },
      { pagly_poster: { url: "https://cdn.example/poster.jpg" } },
      { pagly_poster: { file_id: "file_1", url: "javascript:alert(1)" } },
    ]) {
      expect(linkedVideoPoster(metadata)).toBeNull()
    }
  })
})
