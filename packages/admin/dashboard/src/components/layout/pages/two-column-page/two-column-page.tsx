import { clx } from "@medusajs/ui"
import { Children, ComponentPropsWithoutRef, ComponentType } from "react"
import { Outlet } from "react-router-dom"
import {
  JsonViewSection,
  SHOW_DETAIL_PAGE_JSON_VIEW,
} from "../../../common/json-view-section"
import { MetadataSection } from "../../../common/metadata-section"
import { PAGE_HEADER_CLASSES } from "../../pagly-page/page-header"
import { PageProps, WidgetProps } from "../types"
import { RequiredPermissionsSection } from "../../../common/required-permissions-section"

interface TwoColumnWidgetProps extends WidgetProps {
  sideBefore: ComponentType<any>[]
  sideAfter: ComponentType<any>[]
}

interface TwoColumnPageProps<TData> extends PageProps<TData> {
  widgets: TwoColumnWidgetProps
  /**
   * Optional section rendered under the JSON section.
   */
  requiredPermissionsSection?: ComponentPropsWithoutRef<"div">["children"]
  /**
   * Pagly: the Companion App's spacing, cards 20px apart and a 360px side
   * column.
   */
  spacing?: "pagly"
}

const Root = <TData,>({
  children,
  /**
   * Widgets to be rendered in the main content area and sidebar.
   */
  widgets,
  /**
   * Data to be passed to widgets, JSON view, and Metadata view.
   */
  data,
  /**
   * Whether to show JSON view of the data. Defaults to false.
   */
  showJSON = false,
  /**
   * Whether to show metadata view of the data. Defaults to false.
   */
  showMetadata = false,
  /**
   * Optional section rendered under the JSON section.
   */
  requiredPermissionsSection = <RequiredPermissionsSection />,
  /**
   * Whether to render an outlet for children routes. Defaults to true.
   */
  hasOutlet = true,
  spacing,
  header,
}: TwoColumnPageProps<TData>) => {
  const pagly = spacing === "pagly"
  const widgetProps = { data }
  const { before, after, sideBefore, sideAfter } = widgets

  if (showJSON && !data) {
    if (process.env.NODE_ENV === "development") {
      console.warn(
        "`showJSON` is true but no data is provided. To display JSON, provide data prop."
      )
    }

    showJSON = false
  }

  if (showMetadata && !data) {
    if (process.env.NODE_ENV === "development") {
      console.warn(
        "`showMetadata` is true but no data is provided. To display metadata, provide data prop."
      )
    }

    showMetadata = false
  }

  const childrenArray = Children.toArray(children)

  if (childrenArray.length !== 2) {
    throw new Error("TwoColumnPage expects exactly two children")
  }

  const [main, sidebar] = childrenArray
  const showExtraData = showJSON || showMetadata

  const page = (
    <div className={clx("flex w-full flex-col", pagly ? "gap-y-5" : "gap-y-3")}>
      {before.map((Component, i) => {
        return <Component {...widgetProps} key={i} />
      })}
      <div
        className={clx(
          "flex w-full flex-col items-start xl:grid",
          pagly
            ? "gap-5 xl:grid-cols-[minmax(0,_1fr)_360px]"
            : "gap-x-4 gap-y-3 xl:grid-cols-[minmax(0,_1fr)_440px]"
        )}
      >
        <div
          className={clx(
            "flex w-full min-w-0 flex-col",
            pagly ? "gap-y-5" : "gap-y-3"
          )}
        >
          {main}
          {after.map((Component, i) => {
            return <Component {...widgetProps} key={i} />
          })}
          {showExtraData && (
            <div className="hidden flex-col gap-y-3 xl:flex">
              {showMetadata && <MetadataSection data={data!} />}
              {showJSON && SHOW_DETAIL_PAGE_JSON_VIEW && (
                <JsonViewSection data={data!} />
              )}
              {showJSON && requiredPermissionsSection}
            </div>
          )}
        </div>
        <div
          className={clx(
            "flex w-full flex-col xl:mt-0",
            pagly ? "gap-y-5" : "gap-y-3"
          )}
        >
          {sideBefore.map((Component, i) => {
            return <Component {...widgetProps} key={i} />
          })}
          {sidebar}
          {sideAfter.map((Component, i) => {
            return <Component {...widgetProps} key={i} />
          })}
          {showExtraData && (
            <div className="flex flex-col gap-y-3 xl:hidden">
              {showMetadata && <MetadataSection data={data!} />}
              {showJSON && SHOW_DETAIL_PAGE_JSON_VIEW && (
                <JsonViewSection data={data!} />
              )}
              {showJSON && requiredPermissionsSection}
            </div>
          )}
        </div>
      </div>
      {hasOutlet && <Outlet />}
    </div>
  )

  // Pagly: the page header spans both columns, 20px over them.
  if (!header) {
    return page
  }

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      {header}
      {page}
    </div>
  )
}

const Main = ({
  children,
  className,
  ...props
}: ComponentPropsWithoutRef<"div">) => {
  return (
    <div className={clx("flex w-full flex-col gap-y-3", className)} {...props}>
      {children}
    </div>
  )
}

/**
 * Pagly: a plain side column, the way Shopify draws it. Cards stay for the main
 * column; here each section (a plugin's too) loses its card and is split from
 * the next by a hairline, and the rows inside it lose their own lines.
 */
const PLAIN_SIDE = clx(
  "gap-y-0",
  "[&>*]:!rounded-none [&>*]:!bg-transparent [&>*]:!shadow-none",
  "[&>*+*]:border-ui-border-base [&>*+*]:border-t",
  "[&>*>*+*]:!border-t-0"
)

const Sidebar = ({
  children,
  className,
  plain,
  ...props
}: ComponentPropsWithoutRef<"div"> & {
  /** Pagly: sections without cards (order and product pages). */
  plain?: boolean
}) => {
  return (
    <div
      data-side={plain ? "plain" : undefined}
      className={clx(
        "flex w-full max-w-[100%] flex-col gap-y-3 xl:mt-0 xl:max-w-[440px]",
        plain && PLAIN_SIDE,
        className
      )}
      {...props}
    >
      {children}
    </div>
  )
}

export const TwoColumnPage = Object.assign(Root, { Main, Sidebar })
