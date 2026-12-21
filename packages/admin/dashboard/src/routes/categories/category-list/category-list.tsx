import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import {
  CategoryListTable,
  useCategoryList,
} from "./components/category-list-table"

export const CategoryList = () => {
  const { t } = useTranslation()
  // The table's own query, read from the cache: organizing needs categories.
  const { product_categories } = useCategoryList()
  const showRankingAction =
    !!product_categories && product_categories.length > 0

  return (
    <PaglyListPage
      title={t("categories.domain")}
      actions={
        <>
          {showRankingAction && (
            <Button size="small" variant="secondary" asChild>
              <Link to="organize">{t("categories.organize.action")}</Link>
            </Button>
          )}
          <Button size="small" variant="primary" asChild>
            <Link to="create">{t("actions.create")}</Link>
          </Button>
        </>
      }
    >
      <LayoutComposer
        widgetsZonePrefix="product_category.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <>
              <LayoutComposer.Entry id="CategoryListTable">
                <CategoryListTable />
              </LayoutComposer.Entry>
            </>
          ),
        }}
      />
    </PaglyListPage>
  )
}
