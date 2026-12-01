import { clx } from "@medusajs/ui"
import { ReactNode, createElement, useMemo } from "react"

/**
 * Pagly: a product description as the shopper reads it: paragraphs, bold,
 * lists, links and pictures. Only these tags and attributes are kept; every
 * other element keeps its text, and nothing is set as raw HTML.
 */
const TAGS = new Set([
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "ul",
  "ol",
  "li",
  "h2",
  "h3",
  "h4",
  "blockquote",
  "a",
  "img",
])

const SAFE_URL = /^(https?:\/\/|\/(?!\/))/i

const CLASSES: Record<string, string> = {
  p: "mb-[15px] last:mb-0",
  ul: "mb-[15px] list-disc ps-[21px] last:mb-0",
  ol: "mb-[15px] list-decimal ps-[21px] last:mb-0",
  h2: "txt-compact-medium-plus mb-2",
  h3: "txt-compact-small-plus mb-2",
  h4: "txt-compact-small-plus mb-2",
  strong: "font-semibold",
  b: "font-semibold",
  blockquote: "border-ui-border-base mb-[15px] border-s-2 ps-3",
  a: "text-ui-fg-interactive underline underline-offset-2",
  img: "my-[15px] max-h-[360px] w-auto rounded-md",
}

const toReact = (node: Node, key: number): ReactNode => {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null
  }
  const el = node as Element
  const tag = el.tagName.toLowerCase()
  const children = Array.from(el.childNodes).map(toReact)

  if (!TAGS.has(tag)) {
    return children.length ? createElement("span", { key }, ...children) : null
  }
  if (tag === "br") {
    return createElement("br", { key })
  }
  if (tag === "img") {
    const src = el.getAttribute("src") ?? ""
    return SAFE_URL.test(src)
      ? createElement("img", {
          key,
          src,
          alt: el.getAttribute("alt") ?? "",
          className: CLASSES.img,
        })
      : null
  }
  const props: Record<string, unknown> = { key, className: CLASSES[tag] }
  if (tag === "a") {
    const href = el.getAttribute("href") ?? ""
    if (SAFE_URL.test(href)) {
      props.href = href
      props.target = "_blank"
      props.rel = "noopener noreferrer"
    }
  }
  return createElement(tag, props, ...children)
}

/** Parses description HTML into the allowed elements, for the page or a test. */
export const richTextNodes = (html: string): ReactNode[] => {
  if (!html.trim() || typeof DOMParser === "undefined") {
    return []
  }
  const doc = new DOMParser().parseFromString(html, "text/html")
  return Array.from(doc.body.childNodes).map(toReact)
}

export const RichTextView = ({
  html,
  className,
}: {
  html: string
  className?: string
}) => {
  const nodes = useMemo(() => richTextNodes(html), [html])
  return (
    <div className={clx("txt-small text-ui-fg-base leading-[25px]", className)}>
      {nodes}
    </div>
  )
}
