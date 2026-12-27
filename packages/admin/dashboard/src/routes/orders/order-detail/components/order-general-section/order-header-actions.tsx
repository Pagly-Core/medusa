import { TriangleDownMini } from "@medusajs/icons"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import {
  Action,
  ActionMenu,
} from "../../../../../components/common/action-menu"
import { ExtendedOrder } from "../../constants"
import {
  OrderAction,
  OrderActionButton,
  ReturnButton,
  useOrderActions,
} from "../order-actions"

const toEntry = ({ off, ...action }: OrderAction): Action => ({
  ...action,
  disabled: !!off,
  disabledHint: off,
})

/**
 * Pagly: what people come to an order for, as buttons at its top: refund, and
 * return or exchange. The rare ones are in "Más acciones". On a phone the
 * three share a row, the refund first.
 */
export const OrderHeaderActions = ({ order }: { order: ExtendedOrder }) => {
  const { t } = useTranslation()
  const actions = useOrderActions(order)
  const { refund, edit, exchange, claim, transfer, cancel } = actions

  const rare = [edit, exchange, claim, transfer].flatMap(
    (action) => action ?? []
  )

  return (
    <>
      {cancel && (
        <ActionMenu
          align="end"
          groups={[
            { actions: rare.map(toEntry) },
            { actions: [{ ...toEntry(cancel), danger: true }] },
          ]}
        >
          <Button
            type="button"
            size="small"
            variant="secondary"
            aria-label={t("orders.actions.more")}
            className="max-md:min-h-11 max-sm:order-last"
          >
            <span className="max-sm:hidden">{t("orders.actions.more")}</span>
            <span className="sm:hidden">{t("orders.actions.moreShort")}</span>
            <TriangleDownMini />
          </Button>
        </ActionMenu>
      )}
      <ReturnButton actions={actions} className="max-sm:flex-1" />
      {refund && (
        <OrderActionButton
          action={refund}
          className="max-sm:order-first max-sm:flex-1"
        />
      )}
    </>
  )
}
