import {
  BigNumberInput,
  CartDTO,
  CartLineItemDTO,
  CreateCartCreateLineItemDTO,
  CustomerDTO,
  OrderWorkflow,
  ProductVariantDTO,
  RegionDTO,
  UpdateLineItemDTO,
  UpdateLineItemWithSelectorDTO,
} from "@medusajs/framework/types"
import {
  filterObjectByKeys,
  isDefined,
  MedusaError,
  ProductStatus,
  simpleHash,
} from "@medusajs/framework/utils"
import {
  createHook,
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowData,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { useQueryGraphStep } from "../../common"
import { getVariantPriceSetsStep } from "../steps"
import {
  cartFieldsForPricingContext,
  productVariantsCacheTags,
  productVariantsFields,
} from "../utils/fields"
import {
  prepareLineItemData,
  PrepareLineItemDataInput,
} from "../utils/prepare-line-item-data"
import {
  asCalculatedPriceSet,
  missingPriceLines,
  missingPriceOf,
  MissingPrices,
  missingPriceVariantIds,
} from "../utils/missing-price"
import { missingPricesResult, unitPriceAdditionsResult } from "../utils/schemas"
import {
  UnitPriceAdditionsHookItem,
  withUnitPriceAddition,
} from "../utils/unit-price-addition"

// Pagly: the item type a setUnitPriceAdditions handler receives.
export type { UnitPriceAdditionsHookItem } from "../utils/unit-price-addition"

interface GetVariantsAndItemsWithPricesWorkflowInput {
  cart: Partial<CartDTO> & {
    region?: Partial<RegionDTO>
    region_id?: string
    customer?: Partial<CustomerDTO>
    customer_id?: string
  }
  items?: Partial<
    | CreateCartCreateLineItemDTO
    | CartLineItemDTO
    | OrderWorkflow.OrderAddLineItemWorkflowInput["items"][number]
  >[]
  setPricingContextResult: object
  variants?: {
    id?: string[]
    fields?: string[]
  }
}

type GetVariantsAndItemsWithPricesWorkflowOutput = {
  // The variant can depend on the requested fields and therefore the caller will know better
  variants: (Partial<ProductVariantDTO> & {
    calculated_price: {
      calculated_price: {
        price_list_type: string
      }
      is_calculated_price_tax_inclusive: boolean
      original_amount: BigNumberInput
      calculated_amount: BigNumberInput
    }
  })[]
  lineItems: UpdateLineItemWithSelectorDTO[]
}

interface PrepareVariantsAndItemsWithPricesStepInput {
  cart: GetVariantsAndItemsWithPricesWorkflowInput["cart"]
  items: GetVariantsAndItemsWithPricesWorkflowInput["items"]
  variantsData: any[]
  calculatedPriceSets: Record<string, any>
  /**
   * Pagly: the `setUnitPriceAdditions` hook's result, one amount per item.
   */
  unitPriceAdditions?: number[]
  /**
   * Pagly: the `setMissingPrices` hook's result, prices by line id or by
   * variant id for lines with none in the cart's currency.
   */
  missingPrices?: MissingPrices
}

/**
 * This step builds the line items (with calculated prices) and the variants for
 * a cart, attaching each variant's calculated price. It throws an error if a
 * referenced variant doesn't exist / belongs to an unpublished product, or if a
 * variant has no price.
 */
export const prepareVariantsAndItemsWithPricesStep = createStep(
  "prepare-variants-and-items-with-prices",
  async ({
    cart,
    items: inputItems,
    variantsData,
    calculatedPriceSets,
    unitPriceAdditions,
    missingPrices,
  }: PrepareVariantsAndItemsWithPricesStepInput) => {
    const priceNotFound: string[] = []
    const variantNotFoundOrPublished: string[] = []

    // Index the variants by id so the per-item lookup below is O(1) instead of a
    // `variantsData.find` scan. A cart refresh runs this for every line item, so the
    // scan made the step O(items x variants) on carts with many lines. First match
    // wins, mirroring `find`.
    const variantsById = new Map<string, any>()
    for (const variant of variantsData) {
      if (!variantsById.has(variant.id)) {
        variantsById.set(variant.id, variant)
      }
    }

    const items = (inputItems ?? cart.items ?? []).map((item, index) => {
      const item_ = item as any
      const idLike =
        (item as CartLineItemDTO).id ?? simpleHash(JSON.stringify(item))
      let calculatedPriceSet = calculatedPriceSets[idLike]
      if (!calculatedPriceSet) {
        calculatedPriceSet = calculatedPriceSets[item_.variant_id!]
      }

      const isCustomPrice = item_.is_custom_price ?? isDefined(item?.unit_price)

      // Pagly: a line with no price in the cart's currency takes the one
      // the setMissingPrices hook gave it (its price in another currency,
      // converted).
      const missingPrice =
        item_.variant_id && !isCustomPrice
          ? missingPriceOf(missingPrices, idLike, item_.variant_id)
          : undefined
      if (!calculatedPriceSet && missingPrice) {
        calculatedPriceSet = asCalculatedPriceSet(missingPrice)
      }

      if (!calculatedPriceSet && item_.variant_id && !isCustomPrice) {
        priceNotFound.push(item_.variant_id)
      }

      const variant = variantsById.get(item.variant_id!)
      if (
        (item.variant_id && !variant) || // variant specified but doesn't exist
        (variant &&
          (!variant?.product?.status ||
            variant.product.status !== ProductStatus.PUBLISHED)) // variant exists but product is not published
      ) {
        variantNotFoundOrPublished.push(item_.variant_id)
      }

      if (variant) {
        variant.calculated_price = calculatedPriceSet
      }

      const input: PrepareLineItemDataInput = {
        item: item_,
        variant: variant,
        cartId: cart.id,
        unitPrice: item_.unit_price,
        isTaxInclusive:
          item_.is_tax_inclusive ??
          calculatedPriceSet?.is_calculated_price_tax_inclusive,
        isCustomPrice: isCustomPrice,
      }

      if (variant && !isCustomPrice && calculatedPriceSet) {
        // Pagly: adds the hook's per-unit amount (Personalización add-ons) to
        // the line's price. The price set may be shared with other lines, so
        // it is copied, and the line gets its own variant for compare_at.
        const pricedSet = withUnitPriceAddition(
          calculatedPriceSet,
          unitPriceAdditions?.[index]
        )
        if (pricedSet !== calculatedPriceSet) {
          input.variant = { ...variant, calculated_price: pricedSet }
        }

        input.unitPrice = pricedSet.calculated_amount
        input.isTaxInclusive =
          calculatedPriceSet.is_calculated_price_tax_inclusive
      }

      // Pagly: a stored line's compare-at price is worked out with its price, as
      // `updateLineItemInCartWorkflow` does. The one it had may be of a list
      // that ended, or in the currency the cart was in before.
      const isRepriced = !!item_.id && !isCustomPrice && !!calculatedPriceSet
      if (isRepriced) {
        input.item = { ...item_, compare_at_unit_price: undefined }
      }

      const preparedItem = prepareLineItemData(input)
      if (isRepriced) {
        preparedItem.compare_at_unit_price ??= null
      }

      return {
        selector: { id: (item_ as CartLineItemDTO).id },
        data: preparedItem as Partial<UpdateLineItemDTO>,
      }
    })

    if (variantNotFoundOrPublished.length > 0) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Variants ${variantNotFoundOrPublished.join(
          ", "
        )} do not exist or belong to a product that is not published`
      )
    }
    if (priceNotFound.length > 0) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Variants with IDs ${priceNotFound.join(", ")} do not have a price`
      )
    }

    const result: GetVariantsAndItemsWithPricesWorkflowOutput = {
      variants: variantsData,
      lineItems: items,
    }
    return new StepResponse(result)
  }
)

export const getVariantsAndItemsWithPricesId =
  "get-variant-items-with-prices-workflow"
/**
 * This workflow retrieves product variants and cart line items with their
 * calculated prices. It's used as a sub-workflow when adding items to a cart
 * or refreshing cart prices to attach up-to-date pricing context to each line
 * item.
 *
 * @example
 * const { result } = await getVariantsAndItemsWithPrices(container)
 *   .run({
 *     input: {
 *       cart: { id: "cart_123", items: [] },
 *       setPricingContextResult: {},
 *     },
 *   })
 *
 * @summary
 *
 * Retrieve variants and line items with their calculated prices.
 *
 * @property hooks.setUnitPriceAdditions - Pagly: executed after the variants are retrieved. It receives
 * `{ currency_code, cart, items, variants }` and can return one non-negative amount per item, in the
 * cart's currency. Each amount is added to that item's unit price and, for a sale price, to its
 * compare-at price. Custom-priced items ignore their amount, a missing entry counts as 0, and a
 * handler that throws fails the workflow.
 * @property hooks.setMissingPrices - Pagly: executed after the prices are calculated. It receives
 * `{ currency_code, cart, lines, variant_ids, variants }`, where `lines` are the ones that got no price in
 * the cart's currency, each `{ id, variant_id, context }` with the context it is priced by (its quantity,
 * the region, the customer and their groups), and `variant_ids` their variants. It can return a price for
 * each line by its id, or one for every line of a variant by the variant's
 * (`{ calculated_amount, original_amount?, price_list_type?, is_calculated_price_tax_inclusive? }`),
 * in the cart's currency. A variant left without one fails the workflow as upstream does.
 */
export const getVariantsAndItemsWithPrices = createWorkflow(
  getVariantsAndItemsWithPricesId,
  // Pagly: no explicit return type, so the setUnitPriceAdditions hook stays typed.
  (input: WorkflowData<GetVariantsAndItemsWithPricesWorkflowInput>) => {
    const variantIds = transform({ input }, (data): string[] => {
      if (data.input.variants?.id) {
        return data.input.variants.id
      }

      return Array.from(
        new Set(
          (data.input.cart.items ?? data.input.items ?? []).map(
            (i) => i.variant_id
          )
        )
      ).filter((v): v is string => !!v)
    })

    const cartPricingContext = transform(
      {
        cart: input.cart,
        items: input.items,
        setPricingContextResult: input.setPricingContextResult,
      },
      (
        data
      ): {
        id: string
        variantId: string
        context: Record<string, unknown>
      }[] => {
        const cart = data.cart
        const baseContext = {
          ...filterObjectByKeys(cart, cartFieldsForPricingContext),
          customer: cart.customer,
          region: cart.region,
          ...(data.setPricingContextResult ? data.setPricingContextResult : {}),
          currency_code: cart.currency_code ?? cart.region?.currency_code,
          region_id: cart.region_id,
          customer_id: cart.customer_id,
        }

        return (data.items ?? cart.items ?? [])
          .filter((i) => i.variant_id)
          .map((item) => {
            const idLike =
              (item as CartLineItemDTO).id ?? simpleHash(JSON.stringify(item))
            return {
              id: idLike,
              variantId: item.variant_id!,
              context: {
                ...baseContext,
                quantity: item.quantity,
                is_custom_price: !!item.unit_price,
              },
            }
          })
      }
    )

    const variantQueryFields = transform(
      { variants: input.variants },
      (data) => {
        return data.variants?.fields ?? productVariantsFields
      }
    )

    const { data: variantsData } = useQueryGraphStep({
      entity: "variants",
      fields: variantQueryFields,
      filters: {
        id: variantIds,
      },
      options: {
        cache: {
          tags: productVariantsCacheTags,
          computeAutomaticTags: true,
        },
      },
    }).config({ name: "fetch-variants" })

    // Pagly: lets a plugin add a per-unit amount to each line that is not
    // custom-priced (Personalización add-ons), wherever core prices cart lines.
    const unitPriceAdditionsInput = transform(
      { input },
      ({
        input,
      }): {
        currency_code: string | undefined
        items: UnitPriceAdditionsHookItem[]
      } => {
        return {
          currency_code:
            input.cart.currency_code ?? input.cart.region?.currency_code,
          items: (input.items ??
            input.cart.items ??
            []) as UnitPriceAdditionsHookItem[],
        }
      }
    )

    const setUnitPriceAdditions = createHook(
      "setUnitPriceAdditions",
      {
        currency_code: unitPriceAdditionsInput.currency_code,
        cart: input.cart,
        items: unitPriceAdditionsInput.items,
        variants: variantsData,
      },
      {
        resultValidator: unitPriceAdditionsResult,
      }
    )

    const unitPriceAdditions = setUnitPriceAdditions.getResult()

    const calculatedPriceSets = getVariantPriceSetsStep({
      data: cartPricingContext,
    })

    // Pagly: lets a plugin price the variants that have no price in the
    // cart's currency (a store selling in pesos and dollars converts one).
    const missingPricesInput = transform(
      { input, calculatedPriceSets, cartPricingContext },
      ({ input, calculatedPriceSets, cartPricingContext }) => ({
        currency_code:
          input.cart.currency_code ?? input.cart.region?.currency_code,
        variant_ids: missingPriceVariantIds(
          (input.items ?? input.cart.items ?? []) as any[],
          calculatedPriceSets ?? {}
        ),
        lines: missingPriceLines(
          (input.items ?? input.cart.items ?? []) as any[],
          calculatedPriceSets ?? {},
          cartPricingContext
        ),
      })
    )

    const setMissingPrices = createHook(
      "setMissingPrices",
      {
        currency_code: missingPricesInput.currency_code,
        cart: input.cart,
        lines: missingPricesInput.lines,
        variant_ids: missingPricesInput.variant_ids,
        variants: variantsData,
      },
      {
        resultValidator: missingPricesResult,
      }
    )

    const missingPrices = setMissingPrices.getResult()

    const variantsItemsWithPrices = prepareVariantsAndItemsWithPricesStep({
      cart: input.cart,
      items: input.items,
      variantsData,
      calculatedPriceSets,
      unitPriceAdditions,
      missingPrices,
    })

    return new WorkflowResponse(variantsItemsWithPrices, {
      hooks: [setUnitPriceAdditions, setMissingPrices] as const,
    })
  }
)
