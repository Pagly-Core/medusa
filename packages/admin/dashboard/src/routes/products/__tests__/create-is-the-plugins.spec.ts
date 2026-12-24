import fs from "fs"
import path from "path"
import { describe, expect, it } from "vitest"

const SRC = path.join(__dirname, "../../..")
const read = (file: string) => fs.readFileSync(path.join(SRC, file), "utf8")

/** Pagly: a core route at the same address would hide the plugin's page. */
describe("Crear producto", () => {
  it("leaves /products/create to the plugin", () => {
    const map = read("dashboard-app/routes/get-route.map.tsx")
    const products = map.slice(
      map.indexOf('path: "/products"'),
      map.indexOf("routes/products/product-detail")
    )

    expect(products).toContain("routes/products/product-list")
    expect(products).not.toMatch(/path: "create"/)
  })

  it("is still what the product list opens", () => {
    expect(
      read(
        "routes/products/product-list/components/product-list-table/product-list-table.tsx"
      )
    ).toContain('to: "create"')
  })
})
