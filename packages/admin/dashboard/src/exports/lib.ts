export {
  defineCellRenderer,
  type CellRenderer,
  type CellRendererDefinition,
  type CellAlignment,
  type RenderMode,
  type BuiltInRenderMode,
} from "../lib/table/cell-renderers"

export {
  createTableAdapter,
  type TableAdapter,
} from "../lib/table/table-adapters"

export {
  defineSearchEntity,
  clearSearchEntities,
  getSearchEntity,
  getSearchEntityNames,
  hasSearchEntity,
  type SearchEntityDefinition,
  type SearchEntityShortcut,
  type SearchEntityTransform,
  type SearchLabelTranslator,
} from "../lib/search/search-entities"

export type { Keys } from "../providers/keybind-provider/types"

export {
  currencies,
  getCurrencyDecimalDigits,
  getCurrencySymbol,
  type CurrencyInfo,
} from "../lib/data/currencies"

export {
  getDecimalDigits,
  getLocaleAmount,
  getNativeSymbol,
  getStylizedAmount,
} from "../lib/money-amount-helpers"

export { formatCurrency } from "../lib/format-currency"

// Pagly: a percentage in the admin's language, and an order's number as the
// merchant reads it, for plugins' pages.
export { formatPercentage } from "../lib/percentage-helpers"
export { orderNumber } from "../lib/order-number"

export { castNumber } from "../lib/cast-number"

export {
  metadataFormSchema,
  optionalFloat,
  optionalInt,
  partialFormValidation,
} from "../lib/validation"

export { AddressSchema, EmailSchema } from "../lib/schemas"

export {
  getFormattedAddress,
  getFormattedCountry,
  isSameAddress,
} from "../lib/addresses"

// Pagly: what the plugin parts on orders receive, and what a plugin adds to the order list.
export type {
  OrderFulfillmentPartProps,
  OrderReversalPartProps,
  OrderReversalsPartProps,
  OrderShipmentPrintPartProps,
  OrderUnpaidPartProps,
} from "../lib/order-parts"
export type {
  OrderListColumn,
  OrderListCommand,
  OrderListExtension,
  UseOrderList,
} from "../lib/order-list-extension"

// Pagly: a province's name by its ISO 3166-2 code, for plugins' addresses.
export { provinceName } from "../lib/provinces"
