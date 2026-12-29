import { Control, useWatch } from "react-hook-form"

/**
 * Pagly: what a grid says of its prices, each of which can be saved as it is.
 */
export type CellNotes = {
  /** The form's fields a cell's words go by. */
  fieldsOf: (field: string) => string[]
  noteOf: (field: string, values: unknown[]) => string | undefined
  /** The cell the merchant is on, whose words are read outside the grid. */
  selected: SelectedCell
}

/** Kept out of the grid's state, so that moving over it draws only what reads this. */
export const createSelectedCell = () => {
  let field: string | undefined
  const readers = new Set<() => void>()
  const set = (next: string | undefined) => {
    field = next
    readers.forEach((read) => read())
  }

  return {
    get: () => field,
    subscribe: (read: () => void) => {
      readers.add(read)
      return () => {
        readers.delete(read)
      }
    },
    /** Returns what leaves it, unless another cell was selected since. */
    select: (next: string) => {
      set(next)
      return () => {
        if (field === next) {
          set(undefined)
        }
      }
    },
  }
}

export type SelectedCell = ReturnType<typeof createSelectedCell>

export const useCellNote = (
  control: Control<any>,
  field: string,
  notes?: CellNotes
) => {
  const values = useWatch({ control, name: notes?.fieldsOf(field) ?? [field] })
  return notes?.noteOf(field, values)
}
