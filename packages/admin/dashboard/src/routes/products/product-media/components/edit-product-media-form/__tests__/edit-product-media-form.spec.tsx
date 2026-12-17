// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  // jsdom has no ResizeObserver; the command bar and drag layer ask for one.
  const g = globalThis as Record<string, unknown>
  g.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

const { mutateAsync, handleSuccess, toastError } = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  handleSuccess: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("react-router-dom", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}))

vi.mock("@medusajs/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@medusajs/ui")>()
  return {
    ...actual,
    Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    toast: { success: vi.fn(), error: toastError },
  }
})

vi.mock("../../../../../../components/modals", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <>{children}</>
  return {
    RouteFocusModal: Object.assign(Pass, {
      Form: Pass,
      Header: Pass,
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    }),
    useRouteModal: () => ({ handleSuccess }),
  }
})

vi.mock("../../../../../../components/utilities/keybound-form", () => ({
  KeyboundForm: (props: React.FormHTMLAttributes<HTMLFormElement>) => (
    <form {...props} />
  ),
}))

vi.mock("../../../../../../hooks/api/products", () => ({
  useUpdateProduct: () => ({ mutateAsync, isPending: false }),
}))

vi.mock("../../../../../../lib/client", () => ({ sdk: {} }))

vi.mock("../../../../common/components/upload-media-form-item", () => ({
  UploadMediaFormItem: () => null,
}))

import {
  MEDIA_ALT_HOOK_KEY,
  type MediaAltHook,
} from "../../../../../../lib/media-alt"
import { EditProductMediaForm } from "../edit-product-media-form"

const A = "http://localhost:9000/static/1-a.png"
const B = "http://localhost:9000/static/1-b.png"

const product = {
  id: "prod_1",
  thumbnail: A,
  images: [
    { id: "img_a", url: A },
    { id: "img_b", url: B },
  ],
} as never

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
  return hook
}

const altInputs = () =>
  screen.queryAllByRole("textbox", {
    name: "products.media.altLabel",
  }) as HTMLInputElement[]

const save = () =>
  fireEvent.click(screen.getByRole("button", { name: "actions.save" }))

beforeEach(() => {
  mutateAsync.mockReset()
  mutateAsync.mockImplementation(async (_body, options) =>
    options?.onSuccess?.()
  )
  handleSuccess.mockReset()
  toastError.mockReset()
})

afterEach(() => {
  cleanup()
  delete (globalThis as Record<string, unknown>)[MEDIA_ALT_HOOK_KEY]
})

describe("EditProductMediaForm alt text", () => {
  // Pagly: a tall can (148×370) in the square tile showed only a strip.
  it("shows every photo whole in its tile", () => {
    const { container } = render(<EditProductMediaForm product={product} />)
    const imgs = [...container.querySelectorAll("img")]
    expect(imgs.length).toBeGreaterThan(0)
    for (const img of imgs) {
      expect(img.className).toContain("object-contain")
      expect(img.className).not.toContain("object-cover")
    }
  })

  it("shows no alt field without a media library", () => {
    render(<EditProductMediaForm product={product} />)

    expect(altInputs()).toHaveLength(0)
  })

  it("gives each photo an alt field, filled with the library's words", async () => {
    register({ [A]: "Taza roja de cerámica", [B]: null })
    render(<EditProductMediaForm product={product} />)

    await waitFor(() =>
      expect(altInputs().map((input) => input.value)).toEqual([
        "Taza roja de cerámica",
        "",
      ])
    )
  })

  // A photo kept elsewhere (an imported address) has no library entry to
  // hold words: it gets no field, so nothing typed is silently lost.
  it("gives no alt field to a photo the library never recorded", async () => {
    register({ [A]: "Taza roja de cerámica" })
    render(<EditProductMediaForm product={product} />)

    await waitFor(() => expect(altInputs().map((input) => input.value)).toEqual(["Taza roja de cerámica"]))
  })

  it("describes each photo with its alt", async () => {
    register({ [A]: "Taza roja de cerámica" })
    render(<EditProductMediaForm product={product} />)

    await waitFor(() =>
      expect(
        screen.getAllByRole("img", { name: "Taza roja de cerámica" }).length
      ).toBeGreaterThan(0)
    )
  })

  it("saves only the alts that changed, after the product", async () => {
    const hook = register({ [A]: "Taza roja", [B]: "Taza azul" })
    render(<EditProductMediaForm product={product} />)

    await waitFor(() => expect(altInputs()[0]?.value).toBe("Taza roja"))
    fireEvent.change(altInputs()[0], {
      target: { value: "Taza roja de cerámica, de frente" },
    })
    save()

    await waitFor(() => expect(hook.save).toHaveBeenCalledTimes(1))
    expect(hook.save).toHaveBeenCalledWith([
      { url: A, alt: "Taza roja de cerámica, de frente" },
    ])
    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        images: [
          { id: "img_a", url: A },
          { id: "img_b", url: B },
        ],
      })
    )
    expect(handleSuccess).toHaveBeenCalled()
  })

  it("writes nothing when no alt changed", async () => {
    const hook = register({ [A]: "Taza roja", [B]: null })
    render(<EditProductMediaForm product={product} />)

    await waitFor(() => expect(altInputs()[0]?.value).toBe("Taza roja"))
    save()

    await waitFor(() => expect(handleSuccess).toHaveBeenCalled())
    expect(hook.save).not.toHaveBeenCalled()
  })

  it("keeps the product saved and says so when the words fail to save", async () => {
    const hook = register({ [A]: null, [B]: null })
    ;(hook.save as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("down")
    )
    render(<EditProductMediaForm product={product} />)

    await waitFor(() => expect(altInputs()).toHaveLength(2))
    fireEvent.change(altInputs()[1], { target: { value: "Taza azul" } })
    save()

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("products.media.altFailedToast")
    )
    expect(mutateAsync).toHaveBeenCalled()
    expect(handleSuccess).toHaveBeenCalled()
  })
})

// Pagly: a product's main photo is always its first photo.
describe("EditProductMediaForm main photo", () => {
  const select = (index: number) =>
    fireEvent.click(screen.getAllByRole("checkbox")[index])

  it("makes the next photo the main one when the first is deleted", async () => {
    render(<EditProductMediaForm product={product} />)

    select(0)
    fireEvent.click(screen.getByRole("button", { name: /actions\.delete/ }))
    save()

    await waitFor(() => expect(mutateAsync).toHaveBeenCalled())
    expect(mutateAsync).toHaveBeenCalledWith(
      { images: [{ id: "img_b", url: B }], thumbnail: B }
    )
  })

  it("saves no main photo once every photo is gone", async () => {
    render(<EditProductMediaForm product={product} />)

    select(0)
    select(1)
    fireEvent.click(screen.getByRole("button", { name: /actions\.delete/ }))
    save()

    await waitFor(() => expect(mutateAsync).toHaveBeenCalled())
    expect(mutateAsync).toHaveBeenCalledWith(
      { images: [], thumbnail: null }
    )
  })

  it("lists the photos by rank, and keeps the first as main on save", async () => {
    render(
      <EditProductMediaForm
        product={
          {
            id: "prod_1",
            thumbnail: B,
            images: [
              { id: "img_b", url: B, rank: 1 },
              { id: "img_a", url: A, rank: 0 },
            ],
          } as never
        }
      />
    )

    save()

    await waitFor(() => expect(mutateAsync).toHaveBeenCalled())
    expect(mutateAsync).toHaveBeenCalledWith({
      images: [
        { id: "img_a", url: A },
        { id: "img_b", url: B },
      ],
      thumbnail: A,
    })
  })

  it("moves the photo made main to the front", async () => {
    render(<EditProductMediaForm product={product} />)

    select(1)
    fireEvent.click(
      screen.getByRole("button", { name: /products\.media\.makeThumbnail/ })
    )
    save()

    await waitFor(() => expect(mutateAsync).toHaveBeenCalled())
    expect(mutateAsync).toHaveBeenCalledWith(
      {
        images: [
          { id: "img_b", url: B },
          { id: "img_a", url: A },
        ],
        thumbnail: B,
      }
    )
  })
})

// Pagly: a public YouTube or Vimeo video, pasted beside the uploads, joins
// the photos in the one form the store keeps (pagly-app row 8). It is never
// the main photo, and the admin draws it from the picture the store kept of
// it, loading nothing from the provider.
describe("EditProductMediaForm video links", () => {
  const LINK = "https://www.youtube.com/watch?v=aqz-KE-bpKQ"
  const POSTER = "http://localhost:9000/static/poster-aqz.jpg"

  const linkField = () =>
    screen.getByRole("textbox", {
      name: "products.media.videoLinkLabel",
    }) as HTMLInputElement

  const paste = (link: string) => {
    fireEvent.change(linkField(), { target: { value: link } })
    fireEvent.click(
      screen.getByRole("button", { name: "products.media.videoLinkAdd" })
    )
  }

  it("adds a pasted link after the photos, in its kept form, and saves it", async () => {
    render(<EditProductMediaForm product={product} />)

    paste("https://youtu.be/aqz-KE-bpKQ?si=Xy12_ab-CD")
    expect(linkField().value).toBe("")
    save()

    await waitFor(() => expect(mutateAsync).toHaveBeenCalled())
    expect(mutateAsync).toHaveBeenCalledWith({
      images: [
        { id: "img_a", url: A },
        { id: "img_b", url: B },
        { id: expect.any(String), url: LINK },
      ],
      thumbnail: A,
    })
  })

  it("keeps the first picture the main photo when the link goes first", async () => {
    render(
      <EditProductMediaForm
        product={{ id: "prod_1", thumbnail: null, images: [] } as never}
      />
    )

    paste("https://vimeo.com/76979871")
    save()

    await waitFor(() => expect(mutateAsync).toHaveBeenCalled())
    expect(mutateAsync).toHaveBeenCalledWith({
      images: [{ id: expect.any(String), url: "https://vimeo.com/76979871" }],
      thumbnail: null,
    })
  })

  it("refuses a playlist, says why and adds nothing", async () => {
    render(<EditProductMediaForm product={product} />)

    paste("https://www.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI")
    expect(screen.getByText("products.media.videoLinkInvalid")).toBeTruthy()
    save()

    await waitFor(() => expect(mutateAsync).toHaveBeenCalled())
    expect(mutateAsync).toHaveBeenCalledWith({
      images: [
        { id: "img_a", url: A },
        { id: "img_b", url: B },
      ],
      thumbnail: A,
    })
  })

  it("draws a linked video from its kept picture, never from the provider", () => {
    const { container } = render(
      <EditProductMediaForm
        product={
          {
            id: "prod_1",
            thumbnail: A,
            images: [
              {
                id: "img_v",
                url: LINK,
                metadata: { pagly_poster: { file_id: "file_p", url: POSTER } },
              },
              { id: "img_a", url: A },
            ],
          } as never
        }
      />
    )
    const sources = [...container.querySelectorAll("img, video, iframe")].map(
      (el) => el.getAttribute("src")
    )

    expect(sources).toContain(POSTER)
    expect(sources).not.toContain(LINK)
  })
})
