import {
  repriceCartShippingAfterPromotionsWorkflowId,
  updateCartPromotionsWorkflowId,
} from "@medusajs/core-flows"
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { HttpTypes } from "@medusajs/framework/types"
import { Modules, PromotionActions } from "@medusajs/framework/utils"
import { refetchCart } from "../../helpers"

export const POST = async (
  req: MedusaRequest<HttpTypes.StoreCartAddPromotion, HttpTypes.SelectParams>,
  res: MedusaResponse<HttpTypes.StoreCartResponse>
) => {
  const we = req.scope.resolve(Modules.WORKFLOW_ENGINE)
  const payload = req.validatedBody

  const input = {
    promo_codes: payload.promo_codes,
    cart_id: req.params.id,
    action:
      payload.promo_codes.length > 0
        ? PromotionActions.ADD
        : PromotionActions.REPLACE,
  }

  await we.run(updateCartPromotionsWorkflowId, {
    input: { ...input, force_refresh_payment_collection: false },
  })
  // Pagly: the discounts move the items total a free-over shipping price
  // reads; the payment collection is refreshed after the shipping.
  await we.run(repriceCartShippingAfterPromotionsWorkflowId, {
    input: { ...input, force_refresh_payment_collection: true },
  })

  const cart = await refetchCart(
    req.params.id,
    req.scope,
    req.queryConfig.fields
  )

  res.status(200).json({ cart })
}

export const DELETE = async (
  req: MedusaRequest<
    HttpTypes.StoreCartRemovePromotion,
    HttpTypes.SelectParams
  >,
  res: MedusaResponse<{
    cart: HttpTypes.StoreCart
  }>
) => {
  const we = req.scope.resolve(Modules.WORKFLOW_ENGINE)
  const payload = req.validatedBody

  const input = {
    promo_codes: payload.promo_codes,
    cart_id: req.params.id,
    action: PromotionActions.REMOVE,
  }

  await we.run(updateCartPromotionsWorkflowId, {
    input: { ...input, force_refresh_payment_collection: false },
  })
  // Pagly: the discounts move the items total a free-over shipping price
  // reads; the payment collection is refreshed after the shipping.
  await we.run(repriceCartShippingAfterPromotionsWorkflowId, {
    input: { ...input, force_refresh_payment_collection: true },
  })

  const cart = await refetchCart(
    req.params.id,
    req.scope,
    req.queryConfig.fields
  )

  res.status(200).json({ cart })
}
