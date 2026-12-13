import { isVideoUrl } from "../is-video-url"
import { LINKED_VIDEO_STORED } from "../linked-video"
import { LINKED_VIDEO_FIXTURES } from "../__fixtures__/linked-videos"

describe("isVideoUrl", () => {
  it("knows a video by its file's extension", () => {
    for (const url of [
      "https://cdn.example/tenants/t/01J-clip.mp4",
      "https://cdn.example/a/IMG_0042.MOV",
      "https://cdn.example/a/b.webm",
      "https://cdn.example/a/b.m4v?v=2",
      "/static/1760-clip.mp4#t=1",
    ]) {
      expect(isVideoUrl(url)).toBe(true)
    }
  })

  it("leaves pictures and anything else alone", () => {
    for (const url of [
      "https://cdn.example/a.jpg",
      "https://cdn.example/mp4/a.png",
      "https://cdn.example/a.mp4.png",
      "https://cdn.example/video",
      "",
      null,
      undefined,
    ]) {
      expect(isVideoUrl(url)).toBe(false)
    }
  })

  // Pagly: a YouTube or Vimeo video linked among the photos (pagly-app row 8)
  // is a video too, so it is never the main photo.
  it("knows a linked video by the one form the store keeps it in", () => {
    for (const { stored } of LINKED_VIDEO_FIXTURES.accepted) {
      expect(isVideoUrl(stored)).toBe(true)
    }
  })

  it("leaves a picture alone, whatever its address names", () => {
    for (const url of [
      "https://cdn.example/youtube.jpg",
      "https://cdn.example/www.youtube.com/watch?v=aqz-KE-bpKQ.png",
      "https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg",
      "https://i.vimeocdn.com/video/76979871-d_640.jpg",
      "https://www.youtube.com/watch?v=aqz-KE-bpKQ.jpg",
    ]) {
      expect(isVideoUrl(url)).toBe(false)
    }
  })

  // The store keeps one form per provider; nothing writes another.
  it("knows a link only in its kept form", () => {
    for (const { given, stored } of LINKED_VIDEO_FIXTURES.accepted) {
      if (given !== stored) {
        expect(isVideoUrl(given)).toBe(false)
      }
    }
  })

  it("keeps each provider's form as pagly-app's list names it", () => {
    expect(
      Object.fromEntries(
        Object.entries(LINKED_VIDEO_STORED).map(([host, form]) => [host, form!.source])
      )
    ).toEqual(LINKED_VIDEO_FIXTURES.stored)
  })
})
