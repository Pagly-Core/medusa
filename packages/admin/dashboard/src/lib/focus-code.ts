/**
 * Pagly: puts the cursor back in a code field, at its first empty box, once
 * its button was pressed without the whole code.
 */
export const focusCode = (field: HTMLElement | null) => {
  const boxes = Array.from(field?.querySelectorAll("input") ?? [])
  ;(boxes.find((box) => !box.value) ?? boxes[0])?.focus()
}
