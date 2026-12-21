import { keepPreviousData } from "@tanstack/react-query"

import { useProductCategories } from "../../../../../hooks/api/categories"
import { useCategoryTableQuery } from "./use-category-table-query"

export const CATEGORY_PAGE_SIZE = 20

/**
 * Pagly: the list's categories. The table draws them and the page header
 * reads the same cached query to offer "Organizar" only when there are some.
 */
export const useCategoryList = () => {
  const { raw, searchParams } = useCategoryTableQuery({
    pageSize: CATEGORY_PAGE_SIZE,
  })

  const query = raw.q
    ? {
        include_ancestors_tree: true,
        fields: "id,name,handle,is_active,is_internal,parent_category",
        ...searchParams,
      }
    : {
        include_descendants_tree: true,
        parent_category_id: "null",
        fields: "id,name,category_children,handle,is_internal,is_active",
        ...searchParams,
      }

  const result = useProductCategories(
    {
      ...query,
    },
    {
      placeholderData: keepPreviousData,
    }
  )

  return { ...result, raw }
}
