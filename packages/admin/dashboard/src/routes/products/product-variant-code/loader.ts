import { LoaderFunctionArgs } from "react-router-dom"

import { watchEarlyKeys } from "../../../lib/scan"
import { editProductVariantLoader } from "../../product-variants/product-variant-edit/loader"

export const variantCodeLoader = (args: LoaderFunctionArgs) => {
  watchEarlyKeys()
  return editProductVariantLoader(args)
}
