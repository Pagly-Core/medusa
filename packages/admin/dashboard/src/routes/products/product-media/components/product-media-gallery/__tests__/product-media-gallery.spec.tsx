// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { mutateAsync, retrieve, confirm, toastError } = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  retrieve: vi.fn(),
  confirm: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("react-router-dom", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  useLocation: () => ({ state: { curr: 0 } }),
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

vi.mock("../../../../../../components/modals", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <>{children}</>
  return { RouteFocusModal: { Header: Pass, Body: Pass } }
})

vi.mock("../../../../../../hooks/api/products", () => ({
  useUpdateProduct: () => ({ mutateAsync, isPending: false }),
}))

vi.mock("../../../../../../lib/client", () => ({
  sdk: { admin: { product: { retrieve } } },
}))

import { ProductMediaGallery } from "../product-media-gallery"

const A = "http://localhost:9000/static/1-a.png"
const B = "http://localhost:9000/static/1-b.png"
const NEW = "http://localhost:9000/static/new.png"

const product = {
  id: "prod_1",
  thumbnail: A,
  images: [
    { id: "img_a", url: A, rank: 0 },
    { id: "img_b", url: B, rank: 1 },
  ],
} as never

const remove = () =>
  fireEvent.click(
    screen.getByRole("button", { name: "products.media.deleteImageLabel" })
  )

beforeEach(() => {
  mutateAsync.mockReset()
  retrieve.mockReset()
  toastError.mockReset()
  confirm.mockReset()
  confirm.mockResolvedValue(true)
})

afterEach(cleanup)

// Pagly: an upload on Fotos can end while the gallery is open.
describe("ProductMediaGallery delete", () => {
  it("deletes only the photo shown, not one added while it asked", async () => {
    retrieve.mockResolvedValue({
      product: {
        id: "prod_1",
        thumbnail: A,
        images: [
          { id: "img_a", url: A, rank: 0 },
          { id: "img_b", url: B, rank: 1 },
          { id: "img_new", url: NEW, rank: 2 },
        ],
      },
    })
    render(<ProductMediaGallery product={product} />)
    remove()

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    expect(mutateAsync.mock.calls[0][0]).toEqual({
      images: [
        { id: "img_b", url: B },
        { id: "img_new", url: NEW },
      ],
      thumbnail: B,
    })
  })

  it("stays on the photo while it deletes it, so it never ends blank", async () => {
    let read = (_: unknown) => {}
    retrieve.mockReturnValue(new Promise((resolve) => (read = resolve)))
    const { container, rerender } = render(
      <ProductMediaGallery product={product} />
    )
    // The big photo comes before the small ones.
    const shown = () => container.querySelector("img")?.getAttribute("src")
    remove()
    await waitFor(() => expect(retrieve).toHaveBeenCalledTimes(1))
    fireEvent.keyDown(document, { key: "ArrowRight" })
    expect(shown()).toBe(A)

    read({ product })
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    rerender(
      <ProductMediaGallery
        product={
          {
            id: "prod_1",
            thumbnail: B,
            images: [
              { id: "img_b", url: B, rank: 0 },
              { id: "img_new", url: NEW, rank: 1 },
            ],
          } as never
        }
      />
    )
    expect(shown()).toBe(B)

    // Once it is deleted the arrows move again.
    await waitFor(() => {
      fireEvent.keyDown(document, { key: "ArrowRight" })
      expect(shown()).toBe(NEW)
    })
  })

  it("says so when it can't delete", async () => {
    retrieve.mockResolvedValue({ product })
    mutateAsync.mockImplementation(() => {
      throw new Error("offline")
    })
    render(<ProductMediaGallery product={product} />)
    remove()

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("offline"))
  })
})
