import { readFileSync } from "fs"
import { join } from "path"

/**
 * Pagly: the links a merchant may paste as a product's video, the one form
 * each is kept in, and the links refused. A copy of pagly-app's list
 * (`liquid.parity.json` `linked_videos`), shared with the admin's dashboard.
 */
export type LinkedVideoFixtures = {
  stored: Record<"youtube" | "vimeo", string>
  accepted: { given: string; host: "youtube" | "vimeo"; id: string; stored: string }[]
  refused: { given: string; why: string }[]
}

export const LINKED_VIDEO_FIXTURES: LinkedVideoFixtures = JSON.parse(
  readFileSync(join(__dirname, "linked-videos.json"), "utf8")
)
