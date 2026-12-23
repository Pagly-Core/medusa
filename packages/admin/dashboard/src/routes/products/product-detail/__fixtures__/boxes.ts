/**
 * Pagly: a card holds no box of its own (the merchant's rule, 2026-12-22):
 * its rows, dividers and spacing sit straight in it. The classes that draw a
 * box, on `node` or anything between it and its card. Lines on one side
 * (`border-t`) are dividers, and a state's own classes (`hover:`,
 * `focus-visible:`) don't draw one at rest.
 */
export const boxesAround = (node: Element): string[] => {
  const drawn: string[] = []
  let at: Element | null = node
  while (at && !at.classList.contains("shadow-elevation-card-rest")) {
    drawn.push(
      ...[...at.classList].filter((name) =>
        /^(border|border-dashed|border-\d+|(bg|shadow|ring)-.+|ring)$/.test(
          name
        )
      )
    )
    at = at.parentElement
  }
  if (!at) {
    throw new Error("Not inside a card")
  }
  return drawn
}
