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

const { mutateAsync, handleSuccess, toastError, retrieve } = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  retrieve: vi.fn(),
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

vi.mock("../../../../../../lib/client", () => ({
  sdk: { admin: { product: { retrieve } } },
}))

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
  retrieve.mockReset()
  retrieve.mockResolvedValue({ product })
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

// Pagly: a big video dropped on Fotos can end while its editor is open.
describe("EditProductMediaForm, photos added meanwhile", () => {
  const NEW = "http://localhost:9000/static/new.png"

  it("keeps a photo the product got while the editor was open", async () => {
    render(<EditProductMediaForm product={product} />)
    fireEvent.click(screen.getAllByRole("checkbox")[0])
    fireEvent.click(screen.getByRole("button", { name: /actions\.delete/ }))
    retrieve.mockResolvedValue({
      product: {
        id: "prod_1",
        thumbnail: A,
        images: [
          { id: "img_new", url: NEW, rank: 2 },
          { id: "img_a", url: A, rank: 0 },
          { id: "img_b", url: B, rank: 1 },
        ],
      },
    })
    save()

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    // The one deleted here stays deleted.
    expect(mutateAsync.mock.calls[0][0]).toEqual({
      images: [
        { id: "img_b", url: B },
        { id: "img_new", url: NEW },
      ],
      thumbnail: B,
    })
  })

  it("saves once, however many times it is sent", async () => {
    let saved = () => {}
    mutateAsync.mockReturnValue(new Promise<void>((resolve) => (saved = resolve)))
    render(<EditProductMediaForm product={product} />)
    const form = screen
      .getByRole("button", { name: "actions.save" })
      .closest("form")!
    fireEvent.submit(form)
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    fireEvent.submit(form)
    await new Promise((r) => setTimeout(r, 20))
    saved()

    await waitFor(() => expect(handleSuccess).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 20))
    expect(mutateAsync).toHaveBeenCalledTimes(1)
  })

  it("keeps a main photo once, stored among the others meanwhile", async () => {
    render(
      <EditProductMediaForm
        product={
          {
            id: "prod_1",
            thumbnail: A,
            images: [{ id: "img_b", url: B, rank: 0 }],
          } as never
        }
      />
    )
    retrieve.mockResolvedValue({
      product: {
        id: "prod_1",
        thumbnail: A,
        images: [
          { id: "img_main", url: A, rank: 0 },
          { id: "img_b", url: B, rank: 1 },
          { id: "img_new", url: NEW, rank: 2 },
        ],
      },
    })
    save()

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    expect(
      mutateAsync.mock.calls[0][0].images.map((i: { url: string }) => i.url)
    ).toEqual([A, B, NEW])
  })
})
