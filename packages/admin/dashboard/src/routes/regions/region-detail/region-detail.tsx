import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useLoaderData, useParams } from "react-router-dom"

import { useRegion } from "../../../hooks/api/regions"
import { RegionCountrySection } from "./components/region-country-section"
import { RegionGeneralSection } from "./components/region-general-section"
import { RegionHeaderMenu } from "./components/region-header-menu"
import { regionLoader } from "./loader"

import { SingleColumnPageSkeleton } from "../../../components/common/skeleton"
import {
  LayoutComposer,
  detailPageDefaultEntries,
} from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { usePricePreferences } from "../../../hooks/api/price-preferences"
import { usePlatformPages } from "../../../hooks/api/tenants"
import { REGION_DETAIL_FIELDS } from "./constants"

export const RegionDetail = () => {
  const initialData = useLoaderData() as Awaited<
    ReturnType<typeof regionLoader>
  >

  const { id } = useParams()
  // Pagly: the host takes no change to a region (`regionEdit`), so nothing here offers one.
  const { regionEdit } = usePlatformPages()
  const {
    region,
    isPending: isLoading,
    isError: isRegionError,
    error: regionError,
  } = useRegion(
    id!,
    { fields: REGION_DETAIL_FIELDS },
    {
      initialData,
    }
  )

  const {
    price_preferences: pricePreferences,
    isPending: isLoadingPreferences,
    isError: isPreferencesError,
    error: preferencesError,
  } = usePricePreferences(
    // Pagly: the currency's row too, which a store's region falls back to when it has no row of its
    // own (Pagly-Core/pagly-app#325). Region ids and currency codes never collide.
    {
      attribute: ["region_id", "currency_code"],
      value: region ? [id!, region.currency_code] : [id!],
    },
    { enabled: !!region }
  )

  if (isLoading || isLoadingPreferences || !region) {
    return <SingleColumnPageSkeleton sections={2} showJSON showMetadata />
  }

  if (isRegionError) {
    throw regionError
  }

  if (isPreferencesError) {
    throw preferencesError
  }

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={region.name}
        menu={regionEdit && <RegionHeaderMenu region={region} />}
      />
      <LayoutComposer
        widgetsZonePrefix="region.details"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        data={region}
        sections={{
          main: (
            <>
              <LayoutComposer.Entry id="RegionGeneralSection">
                <RegionGeneralSection
                  region={region}
                  pricePreferences={pricePreferences ?? []}
                />
              </LayoutComposer.Entry>
              <LayoutComposer.Entry id="RegionCountrySection">
                <RegionCountrySection region={region} />
              </LayoutComposer.Entry>
              {detailPageDefaultEntries(region, {
                metadata: regionEdit,
                permissions: false,
              })}
            </>
          ),
        }}
      />
    </div>
  )
}
