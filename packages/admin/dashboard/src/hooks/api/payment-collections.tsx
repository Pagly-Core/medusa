import { FetchError } from "@medusajs/js-sdk"
import { HttpTypes } from "@medusajs/types"
import { useMutation, UseMutationOptions } from "@tanstack/react-query"
import { sdk } from "../../lib/client"
import { isAmountLessThenRoundingError } from "../../lib/money-amount-helpers"
import { isUnpaidCollection } from "../../lib/payment"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { ordersQueryKeys } from "./orders"

const PAYMENT_COLLECTION_QUERY_KEY = "payment-collection" as const
export const paymentCollectionQueryKeys = queryKeysFactory(
  PAYMENT_COLLECTION_QUERY_KEY
)

export const useCreatePaymentCollection = (
  orderId: string,
  options?: UseMutationOptions<
    HttpTypes.AdminPaymentCollectionResponse,
    FetchError,
    HttpTypes.AdminCreatePaymentCollection
  >
) => {
  return useMutation({
    mutationFn: (payload) => sdk.admin.paymentCollection.create(payload),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.details(),
      })

      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.preview(orderId),
      })

      queryClient.invalidateQueries({
        queryKey: paymentCollectionQueryKeys.all,
      })

      options?.onSuccess?.(data, variables, context)
    },
    ...options,
  })
}

export const useMarkPaymentCollectionAsPaid = (
  orderId: string,
  paymentCollectionId: string,
  options?: UseMutationOptions<
    HttpTypes.AdminPaymentCollectionResponse,
    FetchError,
    HttpTypes.AdminMarkPaymentCollectionAsPaid
  >
) => {
  return useMutation({
    mutationFn: (payload) =>
      sdk.admin.paymentCollection.markAsPaid(paymentCollectionId, payload),
    onSuccess: (data, variables, context) => {
      // Pagly: the list and its tabs say who has paid.
      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.lists(),
      })

      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.details(),
      })

      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.preview(orderId),
      })

      queryClient.invalidateQueries({
        queryKey: paymentCollectionQueryKeys.all,
      })

      options?.onSuccess?.(data, variables, context)
    },
    ...options,
  })
}

/**
 * Pagly: records the payment an order owes, for the amount the merchant
 * confirmed. The order is read again first. Its payment collection is used, or
 * made when it has none. Nothing is recorded when it owes another amount now
 * (`changedTo`), or once it was paid (null).
 */
export const useMarkOrderAsPaid = (orderId: string) => {
  return useMutation<
    HttpTypes.AdminPaymentCollectionResponse | { changedTo: number } | null,
    FetchError,
    number
  >({
    mutationFn: async (confirmed) => {
      const { order } = await sdk.admin.order.retrieve(orderId, {
        fields: "id,currency_code,total,+summary,*payment_collections",
      })
      const collections = order.payment_collections ?? []
      const unpaid = collections.find(isUnpaidCollection)
      const amount =
        (unpaid ? unpaid.amount : order.summary?.pending_difference) ?? 0

      // A payment made and given back counts as pending too.
      if (
        (!unpaid && collections.length) ||
        amount <= 0 ||
        isAmountLessThenRoundingError(amount, order.currency_code)
      ) {
        return null
      }

      if (
        !isAmountLessThenRoundingError(amount - confirmed, order.currency_code)
      ) {
        return { changedTo: amount }
      }

      let id = unpaid?.id
      if (!id) {
        const { payment_collection } = await sdk.admin.paymentCollection.create(
          { order_id: orderId, amount }
        )
        id = payment_collection.id
      }

      return sdk.admin.paymentCollection.markAsPaid(id, { order_id: orderId })
    },
    // After a failure too: the page then finds the collection it made.
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ordersQueryKeys.all })
      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.preview(orderId),
      })
      queryClient.invalidateQueries({
        queryKey: paymentCollectionQueryKeys.all,
      })
    },
  })
}

export const useDeletePaymentCollection = (
  orderId: string,
  options?: Omit<
    UseMutationOptions<
      HttpTypes.AdminDeletePaymentCollectionResponse,
      FetchError,
      string
    >,
    "mutationFn"
  >
) => {
  return useMutation({
    mutationFn: (id: string) => sdk.admin.paymentCollection.delete(id),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.details(),
      })

      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.preview(orderId),
      })

      queryClient.invalidateQueries({
        queryKey: paymentCollectionQueryKeys.all,
      })

      options?.onSuccess?.(data, variables, context)
    },
    ...options,
  })
}
