// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.__BACKEND_URL__ = "http://localhost:9000"
  g.__AUTH_TYPE__ = "session"
  g.__JWT_TOKEN_STORAGE_KEY__ = ""
  g.__MAX_UPLOAD_FILE_SIZE__ = undefined

  return {
    handleSuccess: vi.fn(),
    invalidateQueries: vi.fn(),
  }
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("../../../../components/modals", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>

  return {
    RouteDrawer: Object.assign(Pass, {
      Header: Pass,
      Title: Pass,
      Description: Pass,
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    }),
    useRouteModal: () => ({ handleSuccess: mocks.handleSuccess }),
  }
})

vi.mock("../../../../hooks/api", () => ({
  useImportProducts: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useConfirmImportProducts: () => ({ mutateAsync: vi.fn() }),
}))

vi.mock("../../../../lib/query-client", () => ({
  queryClient: { invalidateQueries: mocks.invalidateQueries },
}))

import {
  PRODUCT_IMPORT_KEY,
  type ProductImportProps,
} from "../../../../lib/product-import"
import { productsQueryKeys } from "../../../../hooks/api/products"
import { ProductImport } from "../product-import"

const registry = globalThis as Record<string, unknown>

/** Stands in for the plugin's import: it records its props and offers both. */
const seen: ProductImportProps[] = []
const FakeImport = (props: ProductImportProps) => {
  seen.push(props)

  return (
    <div>
      <button type="button" onClick={props.onProductsChanged}>
        imported
      </button>
      <button type="button" onClick={props.onClose}>
        close
      </button>
    </div>
  )
}

afterEach(() => {
  cleanup()
  delete registry[PRODUCT_IMPORT_KEY]
  seen.length = 0
  mocks.handleSuccess.mockClear()
  mocks.invalidateQueries.mockClear()
})

describe("Productos › Importar", () => {
  it("renders the registered import in place of Medusa's CSV import", () => {
    registry[PRODUCT_IMPORT_KEY] = FakeImport

    render(<ProductImport />)

    expect(screen.getByRole("button", { name: "imported" })).toBeTruthy()
    expect(screen.queryByText("products.import.upload.title")).toBeNull()
    expect(screen.queryByText("products.import.template.title")).toBeNull()
    expect(screen.getByText("products.import.header")).toBeTruthy()
  })

  it("closes the drawer when the import asks to", () => {
    registry[PRODUCT_IMPORT_KEY] = FakeImport

    render(<ProductImport />)
    fireEvent.click(screen.getByRole("button", { name: "close" }))

    expect(mocks.handleSuccess).toHaveBeenCalledTimes(1)
  })

  it("has the product list read again when the import made or published products", () => {
    registry[PRODUCT_IMPORT_KEY] = FakeImport

    render(<ProductImport />)
    fireEvent.click(screen.getByRole("button", { name: "imported" }))

    expect(mocks.invalidateQueries).toHaveBeenCalledWith({
      queryKey: productsQueryKeys.lists(),
    })
    expect(mocks.handleSuccess).not.toHaveBeenCalled()
  })

  it("ignores a registration that isn't a component", () => {
    registry[PRODUCT_IMPORT_KEY] = { not: "a component" }

    render(<ProductImport />)

    expect(screen.getByText("products.import.upload.title")).toBeTruthy()
  })

  it("keeps Medusa's CSV import while nothing is registered", () => {
    render(<ProductImport />)

    expect(screen.getByText("products.import.upload.title")).toBeTruthy()
    expect(seen).toEqual([])
  })

  it("asks for the file when the CSV import is pressed without one", () => {
    render(<ProductImport />)

    fireEvent.click(screen.getByRole("button", { name: "actions.import" }))

    expect(screen.getByRole("alert").textContent).toBe("products.import.upload.fileRequired")
  })
})
