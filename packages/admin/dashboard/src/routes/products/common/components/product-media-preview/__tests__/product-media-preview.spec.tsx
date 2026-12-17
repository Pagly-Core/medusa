// @vitest-environment jsdom
import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { ProductMediaPreview } from "../product-media-preview"

describe("ProductMediaPreview", () => {
  it("draws a picture as a picture", () => {
    const { container } = render(<ProductMediaPreview url="https://cdn.example/a.jpg" className="size-full" />)

    expect(container.querySelector("img")?.getAttribute("src")).toBe("https://cdn.example/a.jpg")
    expect(container.querySelector("video")).toBeNull()
  })

  it("draws a video as its first frame, silent, with a play mark", () => {
    const { container } = render(<ProductMediaPreview url="https://cdn.example/clip.mp4" className="size-full" />)
    const video = container.querySelector("video")

    expect(container.querySelector("img")).toBeNull()
    expect(video?.getAttribute("src")).toBe("https://cdn.example/clip.mp4")
    expect(video?.muted).toBe(true)
    expect(video?.getAttribute("preload")).toBe("metadata")
    expect(video?.hasAttribute("autoplay")).toBe(false)
    expect(container.querySelector("[data-video-mark]")).not.toBeNull()
  })

  // Pagly: a linked YouTube or Vimeo video is drawn from the picture the store
  // kept of it, or as its provider's name; the admin loads nothing from the
  // provider.
  it("draws a linked video as its kept picture, with a play mark", () => {
    const url = "https://www.youtube.com/watch?v=aqz-KE-bpKQ"
    const { container } = render(
      <ProductMediaPreview url={url} poster="https://cdn.example/poster.jpg" className="size-full" />
    )

    expect(container.querySelector("img")?.getAttribute("src")).toBe("https://cdn.example/poster.jpg")
    expect(container.querySelector("video, iframe")).toBeNull()
    expect(container.innerHTML).not.toContain("youtube.com")
    expect(container.querySelector("[data-video-mark]")).not.toBeNull()
  })

  it("draws a linked video with no kept picture as its provider's name", () => {
    const { container } = render(<ProductMediaPreview url="https://vimeo.com/76979871" className="size-full" />)

    expect(container.querySelector("img, video, iframe")).toBeNull()
    expect(container.textContent).toContain("Vimeo")
    expect(container.innerHTML).not.toContain("vimeo.com")
    expect(container.querySelector("[data-video-mark]")).not.toBeNull()
  })
})

