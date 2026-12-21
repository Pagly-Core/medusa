import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useTranslation } from "react-i18next"

import { useMe } from "../../../hooks/api/users"
import { ProfileGeneralSection } from "./components/profile-general-section"
import { ProfileHeaderMenu } from "./components/profile-header-menu"
import { ProfileMfaSection } from "./components/profile-mfa-section/profile-mfa-section"

import { SingleColumnPageSkeleton } from "../../../components/common/skeleton"
import { LayoutComposer } from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"

export const ProfileDetail = () => {
  const { t } = useTranslation()
  const { user, isPending: isLoading, isError, error } = useMe()

  if (isLoading || !user) {
    return <SingleColumnPageSkeleton sections={2} />
  }

  if (isError) {
    throw error
  }

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={t("profile.domain")}
        subtitle={t("profile.manageYourProfileDetails")}
        menu={<ProfileHeaderMenu />}
      />
      <LayoutComposer
        widgetsZonePrefix="profile.details"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <>
              <LayoutComposer.Entry id="ProfileGeneralSection">
                <ProfileGeneralSection user={user} />
              </LayoutComposer.Entry>
              <LayoutComposer.Entry id="ProfileMfaSection">
                <ProfileMfaSection />
              </LayoutComposer.Entry>
            </>
          ),
        }}
      />
    </div>
  )
}
