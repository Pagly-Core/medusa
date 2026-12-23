import { HttpTypes } from "@medusajs/types"

import { useUpdateProduct } from "../../../hooks/api/products"
import { sdk } from "../../../lib/client"

// The change being saved: the next one waits for it to read the photos.
let last: Promise<unknown> = Promise.resolve()

/**
 * Pagly: saves a change to a product's photos on the photos it has when it is
 * saved, not on those the page was drawn with: a long upload, the editor and a
 * delete can each end while another is open. One change at a time.
 */
export const useChangePhotos = (productId: string) => {
  const { mutateAsync, isPending } = useUpdateProduct(productId)

  const changePhotos = (
    change: (now: HttpTypes.AdminProduct) => {
      images: { id?: string; url: string }[]
      thumbnail: string | null
    }
  ) => {
    const saved = last.then(async () => {
      const { product } = await sdk.admin.product.retrieve(productId, {
        fields: "id,thumbnail,*images",
      })
      return mutateAsync(change(product) as HttpTypes.AdminUpdateProduct)
    })
    last = saved.catch(() => {})
    return saved
  }

  return { changePhotos, isPending }
}
