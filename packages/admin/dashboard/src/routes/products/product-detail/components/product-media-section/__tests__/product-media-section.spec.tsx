// @vitest-environment jsdom
import {
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  // jsdom has no ResizeObserver; the command bar asks for one.
  const g = globalThis as Record<string, unknown>
  g.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

const { mutateAsync, upload, retrieve, toastError, confirm } = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  upload: vi.fn(),
  retrieve: vi.fn(),
  toastError: vi.fn(),
  confirm: vi.fn(),
}))

vi.mock("../../../../../../lib/client", () => ({
  sdk: { admin: { upload: { create: upload }, product: { retrieve } } },
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { name?: string }) =>
      options?.name ? `${key} ${options.name}` : key,
  }),
}))

vi.mock("react-router-dom", () => ({
  Link: ({
    children,
    className,
  }: {
    children: React.ReactNode
    className?: string
  }) => (
    <a href="#" className={className}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
}))

vi.mock("@medusajs/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@medusajs/ui")>()
  return {
    ...actual,
    Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    usePrompt: () => confirm,
    toast: { ...actual.toast, error: toastError },
  }
})

vi.mock("../../../../../../components/common/action-menu", () => ({
  ActionMenu: () => null,
}))

vi.mock("../../../../../../hooks/api/products", () => ({
  useUpdateProduct: () => ({ mutateAsync }),
}))

import {
  MEDIA_ALT_HOOK_KEY,
  type MediaAltHook,
} from "../../../../../../lib/media-alt"
import { boxesAround } from "../../../__fixtures__/boxes"
import { ProductMediaSection } from "../product-media-section"

const A = "http://localhost:9000/static/1-a.png"
const B = "http://localhost:9000/static/1-b.png"

const product = {
  id: "prod_1",
  title: "Taza",
  thumbnail: A,
  images: [
    { id: "img_a", url: A },
    { id: "img_b", url: B },
  ],
} as never

// The product as the store has it, whatever the page was drawn with.
let stored: unknown

beforeEach(() => {
  stored = product
  retrieve.mockReset()
  retrieve.mockImplementation(async () => ({ product: stored }))
  toastError.mockReset()
  confirm.mockReset()
  confirm.mockResolvedValue(true)
})

const register = (alts: Record<string, string | null>) => {
  const hook: MediaAltHook = {
    read: vi.fn(async (urls: string[]) =>
      Object.fromEntries(
        urls.filter((url) => url in alts).map((url) => [url, alts[url]])
      )
    ),
    save: vi.fn(async () => {}),
  }
  ;(globalThis as Record<string, unknown>)[MEDIA_ALT_HOOK_KEY] = hook
}

afterEach(() => {
  cleanup()
  delete (globalThis as Record<string, unknown>)[MEDIA_ALT_HOOK_KEY]
})

describe("ProductMediaSection alt text", () => {
  it("describes each photo with its alt, and marks the ones with none", async () => {
    register({ [A]: "Taza roja de cerámica", [B]: null })
    render(<ProductMediaSection product={product} />)

    await waitFor(() =>
      expect(
        screen.getByRole("img", { name: "Taza roja de cerámica" })
      ).toBeTruthy()
    )
    expect(screen.getAllByText("products.media.altMissing")).toHaveLength(1)
    expect(screen.getByText("products.page.photos.altSummary")).toBeTruthy()
  })

  it("marks nothing without a media library", () => {
    render(<ProductMediaSection product={product} />)

    expect(screen.queryByText("products.media.altMissing")).toBeNull()
  })
})

// Pagly: a product's main photo is always its first photo.
describe("ProductMediaSection main photo", () => {
  it("makes the next photo the main one when the first is deleted", async () => {
    mutateAsync.mockReset()
    render(<ProductMediaSection product={product} />)

    fireEvent.click(screen.getAllByRole("checkbox")[0])
    fireEvent.click(screen.getByRole("button", { name: /actions\.delete/ }))

    await waitFor(() => expect(mutateAsync).toHaveBeenCalled())
    expect(mutateAsync.mock.calls[0][0]).toEqual({
      images: [{ id: "img_b", url: B }],
      thumbnail: B,
    })
  })

  it("deletes from the photos as ranked, keeping the next one main", async () => {
    mutateAsync.mockReset()
    stored = {
      id: "prod_1",
      title: "Taza",
      thumbnail: B,
      images: [
        { id: "img_b", url: B, rank: 1 },
        { id: "img_a", url: A, rank: 0 },
      ],
    }
    render(<ProductMediaSection product={stored as never} />)

    fireEvent.click(screen.getAllByRole("checkbox")[0])
    fireEvent.click(screen.getByRole("button", { name: /actions\.delete/ }))

    await waitFor(() => expect(mutateAsync).toHaveBeenCalled())
    expect(mutateAsync.mock.calls[0][0]).toEqual({
      images: [{ id: "img_b", url: B }],
      thumbnail: B,
    })
  })
})

// Pagly: the product page redesign's Fotos card.
describe("ProductMediaSection as Fotos", () => {
  it("is called Fotos, counts the photos, and marks the first as the main one", () => {
    render(<ProductMediaSection product={product} />)

    expect(screen.getByText("products.page.photos.title")).toBeTruthy()
    expect(screen.getByText("2")).toBeTruthy()
    expect(screen.getAllByText("products.page.photos.main")).toHaveLength(1)
  })

  it("ends with a bar that adds photos, or takes them dropped on it", async () => {
    upload.mockResolvedValue({ files: [{ url: "http://localhost:9000/static/new.png" }] })
    render(<ProductMediaSection product={product} />)

    expect(screen.getByText("products.page.photos.addMore")).toBeTruthy()
    const bar = screen.getByText("products.page.photos.orDrop").closest("label")!
    const file = new File(["x"], "new.png", { type: "image/png" })
    fireEvent.drop(bar, { dataTransfer: { files: [file] } })

    await waitFor(() => expect(upload).toHaveBeenCalledWith({ files: [file] }))
    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith({
        images: [
          { id: "img_a", url: A },
          { id: "img_b", url: B },
          { url: "http://localhost:9000/static/new.png" },
        ],
        thumbnail: A,
      })
    )
  })

  it("ignores dropped files that aren't pictures or videos", async () => {
    upload.mockClear()
    render(<ProductMediaSection product={product} />)
    const bar = screen.getByText("products.page.photos.orDrop").closest("label")!
    fireEvent.drop(bar, {
      dataTransfer: { files: [new File(["x"], "notes.txt", { type: "text/plain" })] },
    })
    await new Promise((r) => setTimeout(r, 0))
    expect(upload).not.toHaveBeenCalled()
  })

  // A tall can (148×370, the "monster" store on staging, 2026-12-05) showed
  // only a zoomed strip of its middle in the square tiles: every photo, and
  // every video's first frame, shows whole.
  it("shows every photo whole in its tile, never cropped", () => {
    const V = "http://localhost:9000/static/1-c.mp4"
    const { container } = render(
      <ProductMediaSection
        product={
          {
            id: "prod_1",
            title: "Taza",
            thumbnail: A,
            images: [
              { id: "img_a", url: A },
              { id: "img_b", url: B },
              { id: "img_c", url: V },
            ],
          } as never
        }
      />
    )

    const shown = [...container.querySelectorAll<HTMLElement>("img, video")]
    expect(shown).toHaveLength(3)
    for (const media of shown) {
      expect(media.className).toContain("object-contain")
      expect(media.className).not.toContain("object-cover")
      // The link around it fills the tile, so the photo is sized by the tile.
      const link = media.closest("a")!
      expect(link.className).toContain("block")
      expect(link.className).toContain("size-full")
    }
  })

  it("says the first photo is the one the store shows when there are none", () => {
    render(
      <ProductMediaSection
        product={
          { id: "prod_1", title: "Taza", thumbnail: null, images: [] } as never
        }
      />
    )

    expect(screen.getByText("products.page.photos.empty.title")).toBeTruthy()
    expect(screen.getByText("products.page.photos.empty.detail")).toBeTruthy()
    expect(screen.getByText("products.page.photos.empty.action")).toBeTruthy()
  })
})

// Pagly: no box inside the card, with photos or without, and photos can be
// dropped anywhere on it.
describe("ProductMediaSection, straight in its card", () => {
  const bare = {
    id: "prod_1",
    title: "Taza",
    thumbnail: null,
    images: [],
  } as never
  const NEW = "http://localhost:9000/static/new.png"
  const photo = () => new File(["x"], "new.png", { type: "image/png" })
  const files = (list: File[] = [photo()]) => ({
    dataTransfer: { types: ["Files"], files: list },
  })
  const cardOf = (container: HTMLElement) =>
    container.querySelector<HTMLElement>(".shadow-elevation-card-rest")!
  // jsdom has no DragEvent, so where the drag goes to is set by hand.
  const dragTo = (card: HTMLElement, to: Element) => {
    const event = createEvent.dragLeave(card, files())
    Object.defineProperty(event, "relatedTarget", { value: to })
    fireEvent(card, event)
  }
  const marked = (container: HTMLElement) =>
    cardOf(container).hasAttribute("data-dragging")

  it("asks for the first photos with no box around the words or the button", () => {
    render(<ProductMediaSection product={bare} />)

    for (const words of ["title", "detail", "action"]) {
      const node = screen.getByText(`products.page.photos.empty.${words}`)
      // The button's own fill is a button's, not a box's.
      expect(
        boxesAround(words === "action" ? node.parentElement! : node)
      ).toEqual([])
    }
  })

  it("adds more photos from a plain row", () => {
    render(<ProductMediaSection product={product} />)

    expect(
      boxesAround(screen.getByText("products.page.photos.addMore"))
    ).toEqual([])
    expect(
      boxesAround(screen.getByText("products.page.photos.orDrop"))
    ).toEqual([])
  })

  it("takes the first photo dropped on it, and makes it the main one", async () => {
    mutateAsync.mockReset()
    upload.mockReset()
    stored = bare
    let finish = (_: unknown) => {}
    upload.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    render(<ProductMediaSection product={bare} />)

    const file = photo()
    fireEvent.drop(
      screen.getByText("products.page.photos.empty.title"),
      files([file])
    )

    await waitFor(() => expect(upload).toHaveBeenCalledWith({ files: [file] }))
    expect(
      await screen.findByText("products.page.photos.uploading")
    ).toBeTruthy()
    finish({ files: [{ url: NEW }] })
    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith({
        images: [{ url: NEW }],
        thumbnail: NEW,
      })
    )
    expect(
      await screen.findByText("products.page.photos.empty.action")
    ).toBeTruthy()
  })

  it.each([
    ["without photos", bare, "products.page.photos.empty.title"],
    ["with photos", product, "products.page.photos.addMore"],
  ])(
    "marks the whole card while photos are dragged over it, %s",
    (_, shown, inside) => {
      upload.mockReset()
      upload.mockResolvedValue({ files: [] })
      const { container } = render(<ProductMediaSection product={shown} />)
      const card = cardOf(container)
      const child = screen.getByText(inside)
      expect(marked(container)).toBe(false)

      // Taken: without this the browser opens the file instead.
      expect(fireEvent.dragOver(child, files())).toBe(false)
      expect(marked(container)).toBe(true)
      // Crossing from one part of the card to another is not leaving it.
      dragTo(card, child)
      expect(marked(container)).toBe(true)
      dragTo(card, document.body)
      expect(marked(container)).toBe(false)

      fireEvent.dragOver(child, files())
      expect(fireEvent.drop(child, files())).toBe(false)
      expect(marked(container)).toBe(false)
    }
  )

  it("is not a place to drop text, a link or one of its own photos", () => {
    upload.mockReset()
    const { container } = render(<ProductMediaSection product={product} />)
    const card = cardOf(container)

    fireEvent.dragOver(card, {
      dataTransfer: { types: ["text/plain"], files: [] },
    })
    expect(marked(container)).toBe(false)

    // The browser offers a photo of the page as a file too: dropping it back
    // would add it twice.
    const own = container.querySelector("img")!
    fireEvent.dragStart(own, files())
    fireEvent.dragOver(card, files())
    expect(marked(container)).toBe(false)
    fireEvent.drop(card, files())
    expect(upload).not.toHaveBeenCalled()

    fireEvent.dragEnd(own, files())
    fireEvent.dragOver(card, files())
    expect(marked(container)).toBe(true)
  })

  // Review of #183: a big video took minutes, and what was saved when it
  // ended was the photos of when it was dropped.
  it.each([
    ["without photos", bare, "products.page.photos.empty.title"],
    ["with photos", product, "products.page.photos.addMore"],
  ])(
    "keeps the photos changed while a drop was uploading, %s",
    async (_, shown, on) => {
      mutateAsync.mockReset()
      upload.mockReset()
      let finish = (_: unknown) => {}
      upload.mockReturnValue(new Promise((resolve) => (finish = resolve)))
      render(<ProductMediaSection product={shown} />)
      fireEvent.drop(screen.getByText(on), files())

      stored = {
        id: "prod_1",
        thumbnail: B,
        images: [
          { id: "img_c", url: `${A}?c`, rank: 1 },
          { id: "img_b", url: B, rank: 0 },
        ],
      }
      finish({ files: [{ url: NEW }] })

      await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
      expect(mutateAsync.mock.calls[0][0]).toEqual({
        images: [
          { id: "img_b", url: B },
          { id: "img_c", url: `${A}?c` },
          { url: NEW },
        ],
        thumbnail: B,
      })
    }
  )

  it("never makes a video the main photo", async () => {
    mutateAsync.mockReset()
    upload.mockReset()
    stored = bare
    const video = "http://localhost:9000/static/new.mp4"
    upload.mockResolvedValue({ files: [{ url: video }] })
    render(<ProductMediaSection product={bare} />)
    fireEvent.drop(
      screen.getByText("products.page.photos.empty.title"),
      files([new File(["x"], "new.mp4", { type: "video/mp4" })])
    )

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    expect(mutateAsync.mock.calls[0][0]).toEqual({
      images: [{ url: video }],
      thumbnail: null,
    })
  })

  it("is not a place to drop a photo from elsewhere on the page", () => {
    upload.mockReset()
    const { container } = render(
      <>
        <img src={A} alt="In the header" />
        <ProductMediaSection product={product} />
      </>
    )
    const card = cardOf(container)

    fireEvent.dragStart(screen.getByAltText("In the header"), files())
    fireEvent.dragOver(card, files())
    expect(marked(container)).toBe(false)
    fireEvent.drop(card, files())
    expect(upload).not.toHaveBeenCalled()

    fireEvent.dragEnd(screen.getByAltText("In the header"), files())
    fireEvent.dragOver(card, files())
    expect(marked(container)).toBe(true)
  })

  it("says which files it can't take, and adds the rest", async () => {
    upload.mockReset()
    upload.mockResolvedValue({ files: [] })
    const { container } = render(<ProductMediaSection product={product} />)
    const card = cardOf(container)
    const pdf = new File(["x"], "ficha.pdf", { type: "application/pdf" })
    const said = "products.page.photos.wrongFormat ficha.pdf"

    // Taken all the same: the browser would open it over the page.
    expect(fireEvent.drop(card, files([pdf]))).toBe(false)
    expect(toastError.mock.calls).toEqual([[said]])
    expect(upload).not.toHaveBeenCalled()

    const good = photo()
    fireEvent.drop(card, files([pdf, good]))
    expect(toastError.mock.calls).toEqual([[said], [said]])
    await waitFor(() => expect(upload).toHaveBeenCalledWith({ files: [good] }))
  })

  it("takes a drop made during an upload, after the one under way", async () => {
    upload.mockReset()
    mutateAsync.mockReset()
    // The store keeps what is saved, as the next drop will read it.
    mutateAsync.mockImplementation(
      async (saved: { images: { id?: string; url: string }[] }) => {
        stored = {
          id: "prod_1",
          thumbnail: A,
          images: saved.images.map((image, rank) => ({
            id: image.id ?? `img_${rank}`,
            url: image.url,
            rank,
          })),
        }
      }
    )
    const finish: ((files: unknown) => void)[] = []
    const fail: ((error: Error) => void)[] = []
    upload.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          finish.push(resolve)
          fail.push(reject)
        })
    )
    const { container } = render(<ProductMediaSection product={product} />)
    const card = cardOf(container)
    const [first, second, third] = [photo(), photo(), photo()]

    fireEvent.drop(card, files([first]))
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1))
    fireEvent.dragOver(card, files())
    expect(marked(container)).toBe(true)
    fireEvent.drop(card, files([second]))
    // From the row too, not only dropped.
    fireEvent.change(container.querySelector("input[type=file]")!, {
      target: { files: [third] },
    })
    expect(upload).toHaveBeenCalledTimes(1)
    expect(screen.getByText("products.page.photos.uploading")).toBeTruthy()

    // One that fails is said, and doesn't stop the ones after it.
    fail[0](new Error("offline"))
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2))
    expect(toastError).toHaveBeenCalledWith("products.media.failedToUpload")
    expect(upload.mock.calls[1][0]).toEqual({ files: [second] })
    finish[1]({ files: [{ url: `${NEW}?2` }] })
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(3))
    expect(screen.getByText("products.page.photos.uploading")).toBeTruthy()
    finish[2]({ files: [{ url: `${NEW}?3` }] })

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(2))
    expect(
      mutateAsync.mock.calls[1][0].images.map((i: { url: string }) => i.url)
    ).toEqual([A, B, `${NEW}?2`, `${NEW}?3`])
    await waitFor(() =>
      expect(screen.queryByText("products.page.photos.uploading")).toBeNull()
    )
  })

  // Review of #183: 205 by 20 pixels on a phone.
  it("adds photos from anywhere on its last row", () => {
    const { container } = render(<ProductMediaSection product={product} />)
    const row = screen
      .getByText("products.page.photos.addMore")
      .closest("label")!

    expect(row.parentElement).toBe(cardOf(container))
    expect(row.className).toMatch(/(^| )flex /)
    expect(row.className).toContain("min-h-11")
  })

  // Second review of #183. A video is known by its file's extension: one with
  // another would have become the main photo.
  it("takes only the videos it knows as videos, dropped or picked", async () => {
    upload.mockReset()
    stored = bare
    const { container, rerender } = render(
      <ProductMediaSection product={bare} />
    )
    fireEvent.drop(
      cardOf(container),
      files([new File(["x"], "clip.avi", { type: "video/x-msvideo" })])
    )
    await new Promise((r) => setTimeout(r, 0))
    expect(upload).not.toHaveBeenCalled()
    expect(toastError.mock.calls).toEqual([
      ["products.page.photos.wrongFormat clip.avi"],
    ])

    rerender(<ProductMediaSection product={product} />)
    const offered = container
      .querySelector("input[type=file]")!
      .getAttribute("accept")!
      .split(",")
    expect(offered).toContain(".mp4")
    expect(offered).toContain("image/jpeg")
    expect(offered.filter((type) => type.endsWith("/*"))).toEqual([])
  })

  it("goes by the extension of a file the browser gives no type", async () => {
    upload.mockReset()
    upload.mockResolvedValue({ files: [] })
    const { container } = render(<ProductMediaSection product={product} />)

    fireEvent.drop(
      cardOf(container),
      files([new File(["x"], "Taza.WEBP"), new File(["x"], "no-name")])
    )

    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1))
    const sent = upload.mock.calls[0][0].files as File[]
    expect(sent.map((f) => [f.name, f.type])).toEqual([
      ["Taza.WEBP", "image/webp"],
    ])
    expect(toastError.mock.calls).toEqual([
      ["products.page.photos.wrongFormat no-name"],
    ])
  })

  // The store keeps a HEIC as it is, and most browsers can't show one.
  it.each(["", "image/heic"])(
    "doesn't take a HEIC photo, with type '%s'",
    async (type) => {
      upload.mockReset()
      const { container } = render(<ProductMediaSection product={product} />)
      fireEvent.drop(
        cardOf(container),
        files([new File(["x"], "IMG_0042.HEIC", { type })])
      )
      await new Promise((r) => setTimeout(r, 0))
      expect(upload).not.toHaveBeenCalled()
      expect(toastError.mock.calls).toEqual([
        ["products.page.photos.wrongFormat IMG_0042.HEIC"],
      ])
    }
  )

  it("deletes only what was marked, not a photo added while it asked", async () => {
    mutateAsync.mockReset()
    let answer = (_: boolean) => {}
    confirm.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    render(<ProductMediaSection product={product} />)
    fireEvent.click(screen.getAllByRole("checkbox")[0])
    fireEvent.click(screen.getByRole("button", { name: /actions\.delete/ }))

    stored = {
      id: "prod_1",
      thumbnail: A,
      images: [
        { id: "img_a", url: A, rank: 0 },
        { id: "img_b", url: B, rank: 1 },
        { id: "img_new", url: NEW, rank: 2 },
      ],
    }
    answer(true)

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    expect(mutateAsync.mock.calls[0][0]).toEqual({
      images: [
        { id: "img_b", url: B },
        { id: "img_new", url: NEW },
      ],
      thumbnail: B,
    })
  })

  it("lets one change be saved before it reads the photos for the next", async () => {
    upload.mockReset()
    upload.mockResolvedValue({ files: [{ url: NEW }] })
    mutateAsync.mockReset()
    let saved = () => {}
    mutateAsync.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          saved = () => {
            stored = {
              id: "prod_1",
              thumbnail: A,
              images: [
                { id: "img_a", url: A, rank: 0 },
                { id: "img_b", url: B, rank: 1 },
                { id: "img_new", url: NEW, rank: 2 },
              ],
            }
            resolve()
          }
        })
    )
    const { container } = render(<ProductMediaSection product={product} />)
    fireEvent.drop(cardOf(container), files())
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))

    fireEvent.click(screen.getAllByRole("checkbox")[0])
    fireEvent.click(screen.getByRole("button", { name: /actions\.delete/ }))
    await new Promise((r) => setTimeout(r, 20))
    expect(mutateAsync).toHaveBeenCalledTimes(1)
    saved()

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(2))
    expect(
      mutateAsync.mock.calls[1][0].images.map((i: { id?: string }) => i.id)
    ).toEqual(["img_b", "img_new"])
  })

  it("keeps Agregar fotos usable on the empty card while it uploads", async () => {
    upload.mockReset()
    upload.mockReturnValue(new Promise(() => {}))
    const { container } = render(<ProductMediaSection product={bare} />)
    fireEvent.drop(cardOf(container), files())

    expect(
      await screen.findByText("products.page.photos.uploading")
    ).toBeTruthy()
    expect(
      screen.getByText("products.page.photos.empty.action").tagName
    ).toBe("A")
  })

  // An older product's main photo can be kept apart from its photos. An
  // upload stores it among them, under an id of its own.
  it("deletes a main photo that an upload stored among the others meanwhile", async () => {
    mutateAsync.mockReset()
    const apart = {
      id: "prod_1",
      title: "Taza",
      thumbnail: A,
      images: [{ id: "img_b", url: B, rank: 0 }],
    }
    stored = {
      ...apart,
      images: [
        { id: "img_main", url: A, rank: 0 },
        { id: "img_b", url: B, rank: 1 },
        { id: "img_new", url: NEW, rank: 2 },
      ],
    }
    render(<ProductMediaSection product={apart as never} />)
    fireEvent.click(screen.getAllByRole("checkbox")[0])
    fireEvent.click(screen.getByRole("button", { name: /actions\.delete/ }))

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    expect(mutateAsync.mock.calls[0][0]).toEqual({
      images: [
        { id: "img_b", url: B },
        { id: "img_new", url: NEW },
      ],
      thumbnail: B,
    })
  })
})
