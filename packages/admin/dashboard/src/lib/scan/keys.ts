type Key = Pick<KeyboardEvent, "key"> &
  Partial<
    Pick<
      KeyboardEvent,
      "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "getModifierState"
    >
  >

/** The key a scanner ends a code with. */
export const isScanEnd = ({ key, shiftKey }: Key) =>
  key === "Enter" || (key === "Tab" && !shiftKey)

/** Whether the press writes a character: not a shortcut, though AltGr writes. */
export const isCharacter = (event: Key) =>
  event.key.length === 1 &&
  (!!event.getModifierState?.("AltGraph") ||
    !(event.ctrlKey || event.metaKey || event.altKey))
