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
import { ApiKeyHeaderMenu } from "./components/api-key-header-menu"
import { getApiKeyStatusProps } from "../common/utils"
import { useApiKey } from "../../../hooks/api/api-keys"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { ApiKeyType } from "../common/constants"
import { ApiKeyGeneralSection } from "./components/api-key-general-section"
import { ApiKeySalesChannelSection } from "./components/api-key-sales-channel-section"
import { ConfigurableApiKeySalesChannelSection } from "./components/api-key-sales-channel-section/configurable-api-key-sales-channel-section"
import { apiKeyLoader } from "./loader"

export const ApiKeyManagementDetail = () => {
  const initialData = useLoaderData() as Awaited<
    ReturnType<typeof apiKeyLoader>
  >

  const { t } = useTranslation()
  const { id } = useParams()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  const { api_key, isLoading, isError, error } = useApiKey(id!, {
    initialData: initialData,
  })

  if (isLoading || !api_key) {
    return <SingleColumnPageSkeleton showJSON sections={1} />
  }

  const isPublishable = api_key?.type === ApiKeyType.PUBLISHABLE

  if (isError) {
    throw error
  }

  const apiKeyStatus = getApiKeyStatusProps(api_key.revoked_at, t)

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={api_key.title}
        badges={
          <StatusBadge color={apiKeyStatus.color}>
            {apiKeyStatus.label}
          </StatusBadge>
        }
        menu={<ApiKeyHeaderMenu apiKey={api_key} />}
      />
      <LayoutComposer
        widgetsZonePrefix="api_key.details"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        data={api_key}
        sections={{
          main: (
            <>
              <LayoutComposer.Entry id="ApiKeyGeneralSection">
                <ApiKeyGeneralSection apiKey={api_key} />
              </LayoutComposer.Entry>
              {isPublishable && (
                <LayoutComposer.Entry id="ApiKeySalesChannelSection">
                  {isViewConfigEnabled ? (
                    <ConfigurableApiKeySalesChannelSection apiKey={api_key} />
                  ) : (
                    <ApiKeySalesChannelSection apiKey={api_key} />
                  )}
                </LayoutComposer.Entry>
              )}
              {detailPageDefaultEntries(api_key, {
                metadata: false,
                permissions: false,
              })}
            </>
          ),
        }}
      />
    </div>
  )
}
