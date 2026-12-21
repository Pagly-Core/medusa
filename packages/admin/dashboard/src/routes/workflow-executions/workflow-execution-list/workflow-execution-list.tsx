import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useTranslation } from "react-i18next"

import { LayoutComposer } from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { WorkflowExecutionListTable } from "./components/workflow-execution-list-table"

export const WorkflowExcecutionList = () => {
  const { t } = useTranslation()

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader title={t("workflowExecutions.domain")} />
      <LayoutComposer
        widgetsZonePrefix="workflow.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        hasOutlet={false}
        sections={{
          main: (
            <LayoutComposer.Entry id="WorkflowExecutionListTable">
              <WorkflowExecutionListTable />
            </LayoutComposer.Entry>
          ),
        }}
      />
    </div>
  )
}
