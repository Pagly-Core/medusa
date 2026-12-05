// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { Thumbnail } from "../thumbnail"

afterEach(cleanup)

// Pagly: a tall can (148×370) in the row's small box showed only a strip.
describe("Thumbnail", () => {
  it.each(["small", "base", "large"] as const)(
    "shows the whole photo at size %s",
    (size) => {
      const { container } = render(
        <Thumbnail src="http://localhost:9000/static/can.webp" size={size} />
      )
      const img = container.querySelector("img")!
      expect(img.className).toContain("object-contain")
      expect(img.className).not.toContain("object-cover")
    }
  )
})
