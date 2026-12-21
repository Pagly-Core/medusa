import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { StatusBadge } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { useLoaderData, useParams } from "react-router-dom"

import { SingleColumnPageSkeleton } from "../../../components/common/skeleton"
import {
  LayoutComposer,
  detailPageDefaultEntries,
} from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { useCustomer } from "../../../hooks/api/customers"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { PermissionsRequirementsProvider } from "../../../providers/permissions-provider"
import { CustomerAddressSection } from "./components/customer-address-section/customer-address-section"
import {
  CustomerGeneralSection,
  CustomerHeaderMenu,
} from "./components/customer-general-section"
import { CustomerGroupSection } from "./components/customer-group-section"
import { ConfigurableCustomerGroupSection } from "./components/customer-group-section/configurable-customer-group-section"
import { CustomerOrderSection } from "./components/customer-order-section"
import { ConfigurableCustomerOrderSection } from "./components/customer-order-section/configurable-customer-order-section"
import { customerLoader } from "./loader"

export const CustomerDetail = () => {
  const { t } = useTranslation()
  const { id } = useParams()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  const initialData = useLoaderData() as Awaited<
    ReturnType<typeof customerLoader>
  >
  const { customer, isLoading, isError, error } = useCustomer(
    id!,
    { fields: "+*addresses" },
    { initialData }
  )

  if (isLoading || !customer) {
    return <SingleColumnPageSkeleton sections={2} showJSON />
  }

  if (isError) {
    throw error
  }

  return (
    <PermissionsRequirementsProvider>
      <div className={PAGE_HEADER_CLASSES.page}>
        <PageHeader
          title={customer.email}
          badges={
            <StatusBadge color={customer.has_account ? "green" : "orange"}>
              {customer.has_account
                ? t("customers.fields.registered")
                : t("customers.fields.guest")}
            </StatusBadge>
          }
          menu={<CustomerHeaderMenu customer={customer} />}
        />
        <LayoutComposer
          widgetsZonePrefix="customer.details"
          preferredLayoutId={CORE_LAYOUT_IDS.TWO_COLUMN}
          data={customer}
          sections={{
            main: (
              <>
                <LayoutComposer.Entry id="CustomerGeneralSection">
                  <CustomerGeneralSection customer={customer} />
                </LayoutComposer.Entry>
                <LayoutComposer.Entry id="CustomerOrderSection">
                  {isViewConfigEnabled ? (
                    <ConfigurableCustomerOrderSection customer={customer} />
                  ) : (
                    <CustomerOrderSection customer={customer} />
                  )}
                </LayoutComposer.Entry>
                <LayoutComposer.Entry id="CustomerGroupSection">
                  {isViewConfigEnabled ? (
                    <ConfigurableCustomerGroupSection customer={customer} />
                  ) : (
                    <CustomerGroupSection customer={customer} />
                  )}
                </LayoutComposer.Entry>
                {/* Pagly: metadata is edited through metaobjects, not as raw keys. */}
                {detailPageDefaultEntries(customer, { metadata: false })}
              </>
            ),
            side: (
              <>
                <LayoutComposer.Entry id="CustomerAddressSection">
                  <CustomerAddressSection customer={customer} />
                </LayoutComposer.Entry>
              </>
            ),
          }}
        />
      </div>
    </PermissionsRequirementsProvider>
  )
}
