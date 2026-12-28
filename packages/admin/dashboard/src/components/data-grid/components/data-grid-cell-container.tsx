import { ErrorMessage } from "@hookform/error-message"
import { ExclamationCircle } from "@medusajs/icons"
import { Tooltip, clx } from "@medusajs/ui"
import { PropsWithChildren } from "react"
import { get } from "react-hook-form"

import { DataGridCellContainerProps, DataGridErrorRenderProps } from "../types"
import { DataGridRowErrorIndicator } from "./data-grid-row-error-indicator"

export const DataGridCellContainer = ({
  isAnchor,
  isSelected,
  isDragSelected,
  field,
  showOverlay,
  placeholder,
  innerProps,
  overlayProps,
  children,
  errors,
  rowErrors,
  outerComponent,
  isMultiLine,
  problem,
}: DataGridCellContainerProps &
  DataGridErrorRenderProps<any> & {
    isMultiLine?: boolean
    /** Pagly: what is wrong with the cell's own text, before the form says it. */
    problem?: string
  }) => {
  const error = get(errors, field)
  const hasError = !!error || !!problem

  return (
    <div className={clx("group/container relative h-full w-full")}>
      <div
        className={clx(
          "bg-ui-bg-base group/cell relative flex h-full w-full gap-x-2 px-4 py-2.5 outline-none",
          {
            "items-center": !isMultiLine,
            "items-start": isMultiLine,
            "bg-ui-tag-red-bg text-ui-tag-red-text":
              hasError && !isAnchor && !isSelected && !isDragSelected,
            "ring-ui-bg-interactive ring-2 ring-inset": isAnchor,
            "bg-ui-bg-highlight [&:has([data-field]:focus)]:bg-ui-bg-base":
              isSelected || isAnchor,
            "bg-ui-bg-subtle": isDragSelected && !isAnchor,
          }
        )}
        tabIndex={-1}
        {...innerProps}
      >
        {problem ? (
          <CellError message={problem} />
        ) : (
          <ErrorMessage
            name={field}
            errors={errors}
            render={({ message }) => <CellError message={message} />}
          />
        )}
        <div
          className={clx("relative z-[1] flex h-full w-full", {
            "items-center justify-center": !isMultiLine,
            "items-start": isMultiLine,
          })}
        >
          <RenderChildren isAnchor={isAnchor} placeholder={placeholder}>
            {children}
          </RenderChildren>
        </div>
        <DataGridRowErrorIndicator rowErrors={rowErrors} />
        {showOverlay && (
          <div
            {...overlayProps}
            data-cell-overlay="true"
            className="absolute inset-0 z-[2]"
          />
        )}
      </div>
      {outerComponent}
    </div>
  )
}

const CellError = ({ message }: { message: string }) => (
  <div className="flex items-center justify-center">
    <Tooltip content={message} delayDuration={0}>
      <ExclamationCircle
        className="text-ui-tag-red-icon z-[3]"
        role="img"
        aria-label={message}
      />
    </Tooltip>
  </div>
)

const RenderChildren = ({
  isAnchor,
  placeholder,
  children,
}: PropsWithChildren<
  Pick<DataGridCellContainerProps, "isAnchor" | "placeholder">
>) => {
  if (!isAnchor && placeholder) {
    return placeholder
  }

  return children
}
