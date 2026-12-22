// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

let latest: { created_at: string }[] = []

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("../../../../hooks/api", () => ({
  notificationQueryKeys: { all: ["notifications"] },
  useMe: () => ({ user: undefined }),
  useNotifications: () => ({ notifications: latest }),
}))
vi.mock("../../../../lib/client", () => ({ sdk: {} }))
vi.mock("../../../common/infinite-list", () => ({ InfiniteList: () => null }))
vi.mock("../../../common/file-preview", () => ({ FilePreview: () => null }))

import { Notifications } from "../notifications"

afterEach(() => {
  cleanup()
  localStorage.clear()
  latest = []
})

/** Pagly: the bell alone at the top bar's end, a dot on it for what is new. */
describe("the bell", () => {
  const bell = () =>
    screen.getByRole("button", { name: "notifications.domain" })

  it("says what it opens", () => {
    render(<Notifications />)
    expect(bell().querySelector("[data-unread]")).toBeNull()
  })

  it("wears a dot while there is something unread", () => {
    latest = [{ created_at: "2026-12-21T10:00:00.000Z" }]
    render(<Notifications />)
    expect(bell().querySelector("[data-unread]")).toBeTruthy()
  })
})
