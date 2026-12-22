import { HttpTypes } from "@medusajs/types"
import { toast } from "@medusajs/ui"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  closeDraftOrderEditKey,
  useDraftOrderBeginEdit,
} from "../api/draft-orders"

let IS_REQUEST_RUNNING = false

interface UseInitiateOrderEditProps {
  preview?: HttpTypes.AdminOrderPreview
}

export const useInitiateOrderEdit = ({
  preview,
}: UseInitiateOrderEditProps) => {
  const navigate = useNavigate()

  const { mutateAsync } = useDraftOrderBeginEdit(preview?.id!)

  // Pagly: the screen is still up when the draft is read again after its edit
  // was saved or discarded. That edit was this screen's last: another one would
  // stay open, empty, with nobody to close it.
  const mutations = useQueryClient().getMutationCache()
  const [earlier] = useState(() => new Set(mutations.getAll()))

  useEffect(() => {
    async function run() {
      if (IS_REQUEST_RUNNING || !preview) {
        return
      }

      // If an order edit is already in progress, don't try to create a new one.
      if (preview.order_change) {
        return
      }

      const closing = mutations
        .findAll({ mutationKey: closeDraftOrderEditKey(preview.id) })
        .some((m) => !earlier.has(m) && m.state.status !== "error")

      if (closing) {
        return
      }

      IS_REQUEST_RUNNING = true

      try {
        await mutateAsync(undefined, {
          onError: (e) => {
            toast.error(e.message)
            navigate(`/draft-orders/${preview.id}`, { replace: true })
          },
        })
      } catch {
        // Said above. The next screen can still open an edit.
      } finally {
        IS_REQUEST_RUNNING = false
      }
    }

    run()
  }, [preview, navigate, mutateAsync, mutations, earlier])
}
