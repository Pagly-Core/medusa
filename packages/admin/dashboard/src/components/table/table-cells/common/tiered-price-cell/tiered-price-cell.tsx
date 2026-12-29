// Pagly: numbers here go through the ui package's one reader (`readNumber`).
import {
  MouseEventHandler,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
} from "react"
import {
  Control,
  Controller,
  ControllerRenderProps,
  useWatch,
} from "react-hook-form"
import { useNumberProblem, type NumberFieldOptions } from "@medusajs/ui"
import { currencies, CurrencyInfo } from "../../../../../lib/data/currencies"
import { CellNotes, useCellNote } from "./cell-notes"
import { TieredPriceControls } from "./tiered-price-controls"
import { DataGridCellContainer } from "../../../../../components/data-grid/components/data-grid-cell-container"
import {
  useDataGridCell,
  useDataGridCellError,
} from "../../../../../components/data-grid/hooks"
import {
  DataGridCellProps,
  InputProps,
} from "../../../../../components/data-grid/types"
import { DataGridNumberInput } from "../../../../../components/data-grid/components/data-grid-number-input"
import { amountIn } from "../../../../../components/data-grid/numbers"

export interface TieredPriceCellProps<TData, TValue = any>
  extends DataGridCellProps<TData, TValue> {
  code: string
  onOpenModal: (field: string, currency: CurrencyInfo) => void
  getTieredFieldName: (field: string) => string
  /** Pagly: what to say beside the price, which may be saved as it is. */
  notes?: CellNotes
}

export const TieredPriceCell = <TData, TValue = any>({
  context,
  code,
  onOpenModal,
  getTieredFieldName,
  notes,
}: TieredPriceCellProps<TData, TValue>) => {
  const [symbolWidth, setSymbolWidth] = useState(0)

  const measuredRef = useCallback((node: HTMLSpanElement) => {
    if (node) {
      const width = node.offsetWidth
      setSymbolWidth(width)
    }
  }, [])

  const { field, control, renderProps } = useDataGridCell({
    context,
  })
  const errorProps = useDataGridCellError({ context })

  const { container, input } = renderProps
  const { isAnchor } = container
  const currency = currencies[code.toUpperCase()]
  const options = useMemo(() => amountIn(code), [code])
  const problem = useNumberProblem(useWatch({ control, name: field }), options)

  const noteId = useId()
  const note = useCellNote(control, field, notes)
  const described = note ? { "aria-describedby": noteId } : undefined
  const selected = notes?.selected
  useEffect(
    () => (isAnchor ? selected?.select(field) : undefined),
    [isAnchor, field, selected]
  )

  return (
    <Controller
      control={control}
      name={field}
      render={({ field: props }) => {
        return (
          <DataGridCellContainer
            {...container}
            {...errorProps}
            innerProps={{ ...container.innerProps, ...described }}
            problem={problem}
            outerComponent={
              <OuterComponent
                isAnchor={isAnchor}
                field={field}
                control={control}
                symbolWidth={symbolWidth}
                currency={currency}
                onOpenModal={onOpenModal}
                getTieredFieldName={getTieredFieldName}
                note={note}
                noteId={noteId}
                onNoteMouseDown={
                  container.showOverlay
                    ? container.overlayProps.onMouseDown
                    : undefined
                }
              />
            }
          >
            <Inner
              field={props}
              inputProps={{ ...input, ...described }}
              currencyInfo={currency}
              options={options}
              onMeasureSymbol={measuredRef}
            />
          </DataGridCellContainer>
        )
      }}
    />
  )
}

const OuterComponent = ({
  isAnchor,
  field,
  control,
  symbolWidth,
  currency,
  onOpenModal,
  getTieredFieldName,
  note,
  noteId,
  onNoteMouseDown,
}: {
  isAnchor: boolean
  field: string
  control: Control<any>
  symbolWidth: number
  currency: CurrencyInfo
  onOpenModal: (field: string, currency: CurrencyInfo) => void
  getTieredFieldName: (field: string) => string
  note?: string
  noteId: string
  onNoteMouseDown?: MouseEventHandler
}) => {
  const tieredFieldName = getTieredFieldName(field)
  const tiers = useWatch({ control, name: tieredFieldName })

  return (
    <TieredPriceControls
      isTiered={Array.isArray(tiers) && tiers.length > 0}
      isAnchor={isAnchor}
      symbolWidth={symbolWidth}
      onOpenModal={() => onOpenModal(field, currency)}
      note={note}
      noteId={noteId}
      onNoteMouseDown={onNoteMouseDown}
    />
  )
}

const Inner = ({
  field,
  onMeasureSymbol,
  inputProps,
  currencyInfo,
  options,
}: {
  field: ControllerRenderProps<any, string>
  onMeasureSymbol: (node: HTMLSpanElement) => void
  inputProps: InputProps
  currencyInfo: CurrencyInfo
  options: NumberFieldOptions
}) => {
  return (
    <div className="relative flex size-full items-center">
      <span
        className="txt-compact-small text-ui-fg-muted pointer-events-none absolute left-0 w-fit min-w-4"
        aria-hidden
        ref={onMeasureSymbol}
      >
        {currencyInfo.symbol_native}
      </span>
      <DataGridNumberInput
        field={field}
        inputProps={inputProps}
        options={options}
        decimalScale={currencyInfo.decimal_digits}
        className="txt-compact-small w-full flex-1 cursor-default appearance-none bg-transparent pl-[60px] text-right outline-none"
      />
    </div>
  )
}
