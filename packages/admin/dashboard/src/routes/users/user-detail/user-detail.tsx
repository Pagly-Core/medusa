import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useLoaderData, useParams } from "react-router-dom"

import { useUser } from "../../../hooks/api/users"
import { UserGeneralSection } from "./components/user-general-section"
import { UserHeaderMenu } from "./components/user-header-menu"
import { userLoader } from "./loader"

import { SingleColumnPageSkeleton } from "../../../components/common/skeleton"
import {
  LayoutComposer,
  detailPageDefaultEntries,
} from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"

export const UserDetail = () => {
  const initialData = useLoaderData() as Awaited<ReturnType<typeof userLoader>>

  const { id } = useParams()
  const {
    user,
    isPending: isLoading,
    isError,
    error,
  } = useUser(id!, undefined, {
    initialData,
  })

  if (isLoading || !user) {
    return <SingleColumnPageSkeleton sections={1} showJSON showMetadata />
  }

  if (isError) {
    throw error
  }

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader title={user.email} menu={<UserHeaderMenu user={user} />} />
      <LayoutComposer
        widgetsZonePrefix="user.details"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        data={user}
        sections={{
          main: (
            <>
              <LayoutComposer.Entry id="UserGeneralSection">
                <UserGeneralSection user={user} />
              </LayoutComposer.Entry>
              {detailPageDefaultEntries(user, { permissions: false })}
            </>
          ),
        }}
      />
    </div>
  )
}
