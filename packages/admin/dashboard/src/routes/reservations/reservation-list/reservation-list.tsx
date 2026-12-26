import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useTranslation } from "react-i18next"

import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { ReservationListTable } from "./components/reservation-list-table"
import { ConfigurableReservationListTable } from "./components/reservation-list-table/configurable-reservation-list-table"

export const ReservationList = () => {
  const { t } = useTranslation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  return (
    <PaglyListPage
      title={t("reservations.domain")}
      subtitle={isViewConfigEnabled ? t("reservations.subtitle") : undefined}
      primary={{
        label: t("emptyStates.reservations.action"),
        to: "create",
      }}
    >
      <LayoutComposer
        widgetsZonePrefix="reservation.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <>
              <LayoutComposer.Entry id="ReservationListTable">
                {isViewConfigEnabled ? (
                  <ConfigurableReservationListTable />
                ) : (
                  <ReservationListTable />
                )}
              </LayoutComposer.Entry>
            </>
          ),
        }}
      />
    </PaglyListPage>
  )
}
