import {
  createOrderCreditLinesWorkflow,
  CREDIT_LINES_GIVEN,
} from "@medusajs/core-flows"
import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { HttpTypes } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

export const POST = async (
  req: AuthenticatedMedusaRequest<
    HttpTypes.AdminCreateOrderCreditLine,
    HttpTypes.AdminGetOrderParams
  >,
  res: MedusaResponse<HttpTypes.AdminOrderResponse>
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { id } = req.params

  const { idempotency_key, ...creditLine } = req.validatedBody

  await createOrderCreditLinesWorkflow(req.scope)
    .run({ input: { credit_lines: [creditLine], id, idempotency_key } })
    .catch((error) => {
      // Pagly: sent again after its answer was lost. It is answered as it was.
      if (error?.code !== CREDIT_LINES_GIVEN) {
        throw error
      }
    })

  const {
    data: [order],
  } = await query.graph(
    {
      entity: "orders",
      fields: req.queryConfig.fields,
      filters: { id },
    },
    { throwIfKeyNotFound: true }
  )

  res.status(200).json({ order })
}
