import { DataGridCoordinates } from "./types"

export function generateCellId(coords: DataGridCoordinates) {
  return `${coords.row}:${coords.col}`
}

/**
 * Check if a cell is equal to a set of coords
 * @param cell - The cell to compare
 * @param coords - The coords to compare
 * @returns Whether the cell is equal to the coords
 */
export function isCellMatch(
  cell: DataGridCoordinates,
  coords?: DataGridCoordinates | null
) {
  if (!coords) {
    return false
  }

  return cell.row === coords.row && cell.col === coords.col
}

const SPECIAL_FOCUS_KEYS = [".", ","]

export function isSpecialFocusKey(event: KeyboardEvent) {
  return SPECIAL_FOCUS_KEYS.includes(event.key) && event.ctrlKey && event.altKey
}

/**
 * Turns off the keyboard map's cells in the columns the grid hides, so moving
 * with the keyboard never lands in a column nobody can see.
 */
export function disableHiddenColumns(
  matrix: { toggleColumn: (col: number, enabled: boolean) => void },
  columns: { id?: string }[],
  visibility: Record<string, boolean>
) {
  columns.forEach((column, index) => {
    if (column.id && visibility[column.id] === false) {
      matrix.toggleColumn(index, false)
    }
  })
}
