import fs from "fs"
import path from "path"
import { describe, expect, it } from "vitest"

describe("the variant code route", () => {
  it("opens under the product as variant-code", () => {
    const map = fs.readFileSync(
      path.join(
        __dirname,
        "../../../../dashboard-app/routes/get-route.map.tsx"
      ),
      "utf8"
    )

    expect(map).toMatch(
      /path: "variant-code",\s*lazy: \(\) => \{\s*\/\/[^\n]*\n\s*watchEarlyKeys\(\)\s*return import\(\s*"\.\.\/\.\.\/routes\/products\/product-variant-code"\s*\)/
    )
  })
})
