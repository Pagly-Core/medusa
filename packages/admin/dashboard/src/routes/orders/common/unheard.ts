import { FetchError } from "@medusajs/js-sdk"

/** Pagly: nobody knows whether it went: the answer got lost, or the server broke. */
export const isUnheard = ({ status }: FetchError) => !status || status >= 500
