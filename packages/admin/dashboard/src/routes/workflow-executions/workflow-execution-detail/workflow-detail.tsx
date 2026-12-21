import { Copy, StatusBadge } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"

import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { SingleColumnPageSkeleton } from "../../../components/common/skeleton"
import {
  LayoutComposer,
  detailPageDefaultEntries,
} from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { TransactionState } from "../types"
import { getTransactionState, getTransactionStateColor } from "../utils"
import { useWorkflowExecution } from "../../../hooks/api/workflow-executions"
import { WorkflowExecutionGeneralSection } from "./components/workflow-execution-general-section"
import { WorkflowExecutionHistorySection } from "./components/workflow-execution-history-section"
import { WorkflowExecutionPayloadSection } from "./components/workflow-execution-payload-section"
import { WorkflowExecutionTimelineSection } from "./components/workflow-execution-timeline-section"

export const ExecutionDetail = () => {
  const { t } = useTranslation()
  const { id } = useParams()

  const { workflow_execution, isLoading, isError, error } =
    useWorkflowExecution(id!)

  if (isLoading || !workflow_execution) {
    return <SingleColumnPageSkeleton sections={4} showJSON />
  }

  if (isError) {
    throw error
  }

  const cleanId = workflow_execution.id.replace("wf_exec_", "")

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={cleanId}
        badges={
          <>
            <Copy content={cleanId} className="text-ui-fg-muted" />
            <StatusBadge
              color={getTransactionStateColor(
                workflow_execution.state as TransactionState
              )}
            >
              {getTransactionState(
                t,
                workflow_execution.state as TransactionState
              )}
            </StatusBadge>
          </>
        }
      />
      <LayoutComposer
        widgetsZonePrefix="workflow.details"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        data={workflow_execution}
        sections={{
          main: (
            <>
              <LayoutComposer.Entry id="WorkflowExecutionGeneralSection">
                <WorkflowExecutionGeneralSection
                  execution={workflow_execution}
                />
              </LayoutComposer.Entry>
              <LayoutComposer.Entry id="WorkflowExecutionTimelineSection">
                <WorkflowExecutionTimelineSection
                  execution={workflow_execution}
                />
              </LayoutComposer.Entry>
              <LayoutComposer.Entry id="WorkflowExecutionPayloadSection">
                <WorkflowExecutionPayloadSection
                  execution={workflow_execution}
                />
              </LayoutComposer.Entry>
              <LayoutComposer.Entry id="WorkflowExecutionHistorySection">
                <WorkflowExecutionHistorySection
                  execution={workflow_execution}
                />
              </LayoutComposer.Entry>
              {detailPageDefaultEntries(workflow_execution, {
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
