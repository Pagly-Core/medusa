import { render } from "@testing-library/react"
import * as React from "react"

import { Table } from "../table"

describe("Table.Pagination", () => {
  // At 375 px "Next" was cut off at the card's edge: the count and the buttons share one row.
  it("moves the buttons to a second row when they don't fit beside the count", () => {
    const { container } = render(
      <Table.Pagination
        count={48}
        pageSize={20}
        pageCount={3}
        pageIndex={0}
        canPreviousPage={false}
        canNextPage
        previousPage={() => {}}
        nextPage={() => {}}
      />
    )

    expect(container.firstElementChild!.classList.contains("flex-wrap")).toBe(true)
  })
})
