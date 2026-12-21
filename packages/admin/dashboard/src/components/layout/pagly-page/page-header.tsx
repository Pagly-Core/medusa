import { ReactNode } from "react"

import { SegmentTab } from "./pagly-page"

export const PAGE_HEADER_CLASSES: Record<string, string> = {}

export type PageHeaderTabs =
  | { items: SegmentTab[]; param: string; prefix?: string }
  | { items: SegmentTab[]; value: string; onChange: (value: string) => void }

export type PageHeaderProps = {
  title: ReactNode
  subtitle?: ReactNode
  facts?: ReactNode[]
  badges?: ReactNode
  back?: string
  leading?: ReactNode
  menu?: ReactNode
  actions?: ReactNode
  tabs?: PageHeaderTabs
}

export const PageHeader = (_props: PageHeaderProps) => null
