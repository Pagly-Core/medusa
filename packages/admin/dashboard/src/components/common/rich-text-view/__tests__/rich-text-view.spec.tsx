// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { RichTextView } from "../rich-text-view"

afterEach(cleanup)

const view = (html: string) => render(<RichTextView html={html} />).container

describe("RichTextView", () => {
  it("keeps paragraphs, bold, lists, links and pictures", () => {
    const root = view(
      '<p>Una <strong>correa</strong></p><ul><li>Liviana</li></ul><a href="https://salvajes.com">más</a><img src="https://cdn.pagly.app/a.jpg" alt="Correa">'
    )
    expect(root.querySelector("p strong")?.textContent).toBe("correa")
    expect(root.querySelector("ul li")?.textContent).toBe("Liviana")
    const link = root.querySelector("a")!
    expect(link.getAttribute("href")).toBe("https://salvajes.com")
    expect(link.getAttribute("rel")).toBe("noopener noreferrer")
    expect(root.querySelector("img")?.getAttribute("alt")).toBe("Correa")
  })

  it("never runs a script, an event handler or a javascript: link", () => {
    const root = view(
      '<p onclick="alert(1)">Hola</p><script>alert(1)</script><a href="javascript:alert(1)">x</a><img src="x" onerror="alert(1)"><iframe src="https://evil.test"></iframe>'
    )
    expect(root.querySelector("script")).toBeNull()
    expect(root.querySelector("iframe")).toBeNull()
    expect(root.querySelector("[onclick]")).toBeNull()
    expect(root.querySelector("[onerror]")).toBeNull()
    expect(root.querySelector("a")?.hasAttribute("href")).toBe(false)
    expect(root.querySelector("img")).toBeNull()
    expect(root.textContent).toContain("Hola")
  })

  it("drops data: and protocol-relative pictures", () => {
    const root = view(
      '<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="><img src="//evil.test/a.png">'
    )
    expect(root.querySelector("img")).toBeNull()
  })

  it("keeps the text of tags it doesn't allow", () => {
    const root = view("<div><span><em>dentro</em></span></div><table><tr><td>celda</td></tr></table>")
    expect(root.textContent).toContain("dentro")
    expect(root.textContent).toContain("celda")
    expect(root.querySelector("table")).toBeNull()
  })
})
