import {
  AdditionalData,
  CartDTO,
  CustomerDTO,
  RegionDTO,
  UpdateLineItemDTO,
  UpdateLineItemsInCartWorkflowInputDTO,
  UpdateLineItemWithSelectorDTO,
} from "@medusajs/framework/types"
import {
  CartWorkflowEvents,
  deduplicate,
  filterObjectByKeys,
  isDefined,
  isPresent,
  MathBN,
  MedusaError,
  mergeMetadata,
  PriceListType,
} from "@medusajs/framework/utils"
import {
  createHook,
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  when,
  WorkflowData,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { useQueryGraphStep } from "../../common"
import { emitEventStep } from "../../common/steps/emit-event"
import { deleteLineItemsStep } from "../../line-item/steps/delete-line-items"
import { acquireLockStep, releaseLockStep } from "../../locking"
import { getVariantPriceSetsStep, updateLineItemsStep } from "../steps"
import { validateCartStep } from "../steps/validate-cart"
import {
  cartFieldsForPricingContext,
  productVariantsCacheTags,
  productVariantsFields,
} from "../utils/fields"
import { requiredVariantFieldsForInventoryConfirmation } from "../utils/prepare-confirm-inventory-input"
import {
  pricingContextResult,
  unitPriceAdditionsResult,
} from "../utils/schemas"
import {
  UnitPriceAdditionsHookItem,
  withUnitPriceAddition,
} from "../utils/unit-price-addition"
import { confirmVariantInventoryWorkflow } from "./confirm-variant-inventory"
import { refreshCartItemsWorkflow } from "./refresh-cart-items"

export type {
  UpdateLineItemsInCartItemInputDTO,
  UpdateLineItemsInCartWorkflowInputDTO,
} from "@medusajs/framework/types"

const cartFields = cartFieldsForPricingContext.concat(["items.*"])
const variantFields = deduplicate(
  productVariantsFields.concat([
    ...requiredVariantFieldsForInventoryConfirmation,
  ])
)

interface CartQueryDTO extends Omit<CartDTO, "items"> {
  items: NonNullable<CartDTO["items"]>
  customer: CustomerDTO
  region: RegionDTO
}

interface MatchedLineItemUpdate {
  item_id: string
  item: CartQueryDTO["items"][number]
  update: Partial<UpdateLineItemDTO>
}

interface FindLineItemsToUpdateStepInput {
  cart: CartQueryDTO
  input: UpdateLineItemsInCartWorkflowInputDTO & AdditionalData
}

interface FindLineItemsToUpdateStepOutput {
  itemsToUpdate: MatchedLineItemUpdate[]
  itemsToRemove: MatchedLineItemUpdate[]
  variantIds: string[]
}

/**
 * Pagly: finds all line items to update in the cart, validates that every
 * item_id exists and is unique, rejects negative quantities, and splits
 * zero-quantity removals from updates.
 */
export const findLineItemsToUpdateStep = createStep(
  "find-line-items-to-update",
  async ({
    cart,
    input,
  }: FindLineItemsToUpdateStepInput): Promise<
    StepResponse<FindLineItemsToUpdateStepOutput>
  > => {
    const entries = input.items ?? []
    const itemsById = new Map((cart.items ?? []).map((item) => [item.id, item]))
    const seen = new Set<string>()
    const duplicates: string[] = []
    const itemsToUpdate: MatchedLineItemUpdate[] = []
    const itemsToRemove: MatchedLineItemUpdate[] = []

    for (const entry of entries) {
      if (seen.has(entry.item_id)) {
        duplicates.push(entry.item_id)
        continue
      }
      seen.add(entry.item_id)

      const item = itemsById.get(entry.item_id)
      if (!item) {
        throw new MedusaError(
          MedusaError.Types.NOT_FOUND,
          `Line item with id: ${entry.item_id} was not found`
        )
      }

      if (
        isDefined(entry.update?.quantity) &&
        MathBN.lt(entry.update.quantity, 0)
      ) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Item quantity must be greater than or equal to 0`
        )
      }

      const matched: MatchedLineItemUpdate = {
        item_id: entry.item_id,
        item,
        update: entry.update ?? {},
      }

      if (
        isDefined(entry.update?.quantity) &&
        MathBN.eq(entry.update.quantity, 0)
      ) {
        itemsToRemove.push(matched)
      } else {
        itemsToUpdate.push(matched)
      }
    }

    if (duplicates.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Duplicate line item ids in update: ${deduplicate(duplicates).join(
          ", "
        )}`
      )
    }

    const variantIds = deduplicate(
      itemsToUpdate
        .map(({ item }) => item.variant_id)
        .filter((id): id is string => !!id)
    )

    return new StepResponse({ itemsToUpdate, itemsToRemove, variantIds })
  }
)

interface PrepareLineItemsUpdateStepInput {
  itemsToUpdate: MatchedLineItemUpdate[]
  variants?: any[]
  calculatedPriceSets?: Record<string, any>
  /**
   * Pagly: the `setUnitPriceAdditions` hook's result, one amount per updated line.
   */
  unitPriceAdditions?: number[]
}

/**
 * Pagly: builds the batch update payloads for every updated cart line item,
 * resolving per-line calculated prices, per-line unit price additions,
 * compare-at unit prices, and tax inclusivity.
 */
export const prepareLineItemsUpdateStep = createStep(
  "prepare-line-items-update",
  async ({
    itemsToUpdate,
    variants,
    calculatedPriceSets,
    unitPriceAdditions,
  }: PrepareLineItemsUpdateStepInput) => {
    const variantsById = new Map<string, any>(
      (variants ?? []).map((variant) => [variant.id, variant])
    )

    const updates: UpdateLineItemWithSelectorDTO[] = itemsToUpdate.map(
      ({ item_id, item, update }, index) => {
        const variant = item.variant_id
          ? variantsById.get(item.variant_id)
          : undefined

        const updateData: Record<string, any> = {
          ...update,
          unit_price: isDefined(update.unit_price)
            ? update.unit_price
            : item.unit_price,
          is_custom_price: isDefined(update.unit_price)
            ? true
            : item.is_custom_price,
          is_tax_inclusive: item.is_tax_inclusive,
        }

        if (variant && !updateData.is_custom_price) {
          const calculatedPriceSet =
            calculatedPriceSets?.[item_id] ?? calculatedPriceSets?.[variant.id]

          if (
            !calculatedPriceSet ||
            !isDefined(calculatedPriceSet.calculated_amount) ||
            calculatedPriceSet.calculated_amount === null
          ) {
            throw new MedusaError(
              MedusaError.Types.INVALID_DATA,
              `Variant with id: ${variant.id} does not have a price for this context`
            )
          }

          // Pagly: the hook's per-unit amount (Personalización add-ons) is
          // added to the line's price and to its sale compare-at price.
          const calculatedPrice = withUnitPriceAddition(
            calculatedPriceSet,
            unitPriceAdditions?.[index]
          )

          updateData.unit_price = calculatedPrice.calculated_amount
          updateData.is_tax_inclusive =
            !!calculatedPriceSet.is_calculated_price_tax_inclusive

          if (!isDefined(update.compare_at_unit_price)) {
            const isSalePrice =
              calculatedPrice?.calculated_price?.price_list_type ===
              PriceListType.SALE

            updateData.compare_at_unit_price =
              isSalePrice &&
              isDefined(calculatedPrice?.original_amount) &&
              calculatedPrice.original_amount !== null &&
              !MathBN.eq(
                calculatedPrice.original_amount,
                calculatedPrice.calculated_amount
              )
                ? calculatedPrice.original_amount
                : null
          }
        }

        if (!isDefined(updateData.unit_price)) {
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            `Line item ${item.title} has no unit price`
          )
        }

        return {
          selector: {
            id: item_id,
          },
          data: updateData,
        }
      }
    )

    return new StepResponse(updates)
  }
)

export const updateLineItemsInCartWorkflowId = "update-line-items-in-cart"
/**
 * Pagly: updates multiple line items in a cart under a single cart lock,
 * running per-line pricing, `setUnitPriceAdditions`, and combined inventory
 * confirmation across all updated lines before refreshing the cart once.
 * Lines whose quantity is set to 0 are removed in the same locked batch.
 *
 * @summary
 *
 * Update multiple line items in a cart in one locked batch.
 *
 * @property hooks.validate - Executed after the cart and target line items are loaded and before pricing or inventory checks.
 * @property hooks.setPricingContext - Executed before calculating per-line variant prices; returns additional pricing context.
 * @property hooks.setUnitPriceAdditions - Executed after variants are loaded; receives `{ currency_code, cart, items, variants }` for all non-removed lines with merged metadata and updated quantities, returning one non-negative addition per line.
 */
export const updateLineItemsInCartWorkflow = createWorkflow(
  {
    name: updateLineItemsInCartWorkflowId,
    idempotent: false,
  },
  (
    input: WorkflowData<UpdateLineItemsInCartWorkflowInputDTO & AdditionalData>
  ) => {
    acquireLockStep({
      key: input.cart_id,
      timeout: 2,
      ttl: 10,
    })

    const { data: cart } = useQueryGraphStep({
      entity: "cart",
      filters: { id: input.cart_id },
      fields: cartFields,
      options: { throwIfKeyNotFound: true, isList: false },
    }).config({ name: "get-cart" })

    const { itemsToUpdate, itemsToRemove, variantIds } =
      findLineItemsToUpdateStep({ cart, input })

    validateCartStep({ cart })

    const validate = createHook("validate", {
      input,
      cart,
    })

    const updatedItemsForHooks = transform(
      { itemsToUpdate },
      ({ itemsToUpdate }) => itemsToUpdate.map(({ item }) => item)
    )

    const setPricingContext = createHook(
      "setPricingContext",
      {
        cart,
        items: updatedItemsForHooks,
        variantIds,
        additional_data: input.additional_data,
      },
      {
        resultValidator: pricingContextResult,
      }
    )

    const setPricingContextResult = setPricingContext.getResult()

    const variants = when(
      "should-fetch-variants",
      { variantIds },
      ({ variantIds }) => !!variantIds.length
    ).then(() => {
      const { data: variants } = useQueryGraphStep({
        entity: "variants",
        fields: variantFields,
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

      return variants
    })

    const unitPriceAdditionsInput = transform(
      { itemsToUpdate, variants },
      ({
        itemsToUpdate,
        variants,
      }): { items: UnitPriceAdditionsHookItem[]; variants: any[] } => {
        if (!itemsToUpdate.length) {
          return { items: [], variants: [] }
        }

        return {
          items: itemsToUpdate.map(({ item, update }) => {
            const metadata = !isDefined(update.metadata)
              ? item.metadata
              : isPresent(update.metadata)
              ? mergeMetadata(item.metadata ?? {}, update.metadata!)
              : update.metadata

            return {
              ...item,
              quantity: update.quantity ?? item.quantity,
              metadata,
            }
          }),
          variants: variants ?? [],
        }
      }
    )

    const setUnitPriceAdditions = createHook(
      "setUnitPriceAdditions",
      {
        currency_code: cart.currency_code,
        cart,
        items: unitPriceAdditionsInput.items,
        variants: unitPriceAdditionsInput.variants,
      },
      {
        resultValidator: unitPriceAdditionsResult,
      }
    )

    const unitPriceAdditions = setUnitPriceAdditions.getResult()

    const pricingContextBulkData = transform(
      { cart, itemsToUpdate, setPricingContextResult },
      ({ cart, itemsToUpdate, setPricingContextResult }) => {
        if (!itemsToUpdate.length) {
          return []
        }

        const baseContext = {
          ...filterObjectByKeys(cart, cartFieldsForPricingContext),
          ...(setPricingContextResult ? setPricingContextResult : {}),
          currency_code: cart.currency_code,
          region_id: cart.region_id!,
          region: cart.region!,
          customer_id: cart.customer_id!,
          customer: cart.customer!,
        }

        return itemsToUpdate
          .filter(({ item, update }) => {
            const isCustomPrice = isDefined(update.unit_price)
              ? true
              : !!item.is_custom_price

            return !!item.variant_id && !isCustomPrice
          })
          .map(({ item_id, item, update }) => ({
            id: item_id,
            variantId: item.variant_id!,
            context: {
              ...baseContext,
              quantity: update.quantity ?? item.quantity,
              is_custom_price: false,
            },
          }))
      }
    )

    const calculatedPriceSets = when(
      "should-calculate-variant-prices",
      { pricingContextBulkData },
      ({ pricingContextBulkData }) => !!pricingContextBulkData.length
    ).then(() =>
      getVariantPriceSetsStep({
        data: pricingContextBulkData,
      })
    )

    when(
      "should-confirm-inventory",
      { itemsToUpdate, variantIds },
      ({ itemsToUpdate, variantIds }) =>
        !!itemsToUpdate.length && !!variantIds.length
    ).then(() => {
      // Aggregate quantities per variant_id across both updated lines AND any
      // untouched cart lines sharing the same variant (excluding lines being
      // removed in this batch) so combined stock is enforced accurately.
      const itemsForInventory = transform(
        { cart, itemsToUpdate, itemsToRemove },
        ({ cart, itemsToUpdate, itemsToRemove }) => {
          const byVariant = new Map<
            string,
            { variant_id: string; quantity: any; allow_backorder?: boolean }
          >()
          const touchedItemIds = new Set<string>()

          for (const { item_id } of itemsToRemove) {
            touchedItemIds.add(item_id)
          }

          for (const { item_id, item, update } of itemsToUpdate) {
            touchedItemIds.add(item_id)
            if (!item.variant_id) {
              continue
            }
            const qty = update.quantity ?? item.quantity
            const existing = byVariant.get(item.variant_id)
            if (existing) {
              existing.quantity = MathBN.add(existing.quantity, qty)
            } else {
              byVariant.set(item.variant_id, {
                variant_id: item.variant_id,
                quantity: qty,
              })
            }
          }

          for (const cartItem of cart.items ?? []) {
            if (
              touchedItemIds.has(cartItem.id) ||
              !cartItem.variant_id ||
              !byVariant.has(cartItem.variant_id)
            ) {
              continue
            }
            const existing = byVariant.get(cartItem.variant_id)!
            existing.quantity = MathBN.add(existing.quantity, cartItem.quantity)
          }

          return Array.from(byVariant.values())
        }
      )

      confirmVariantInventoryWorkflow.runAsStep({
        input: {
          sales_channel_id: cart.sales_channel_id,
          variants,
          items: itemsForInventory,
        },
      })
    })

    const normalizedPriceSets = transform(
      { calculatedPriceSets },
      ({ calculatedPriceSets }): Record<string, any> =>
        calculatedPriceSets ?? {}
    )

    const preparedUpdates = when(
      "should-prepare-line-item-updates",
      { itemsToUpdate },
      ({ itemsToUpdate }) => !!itemsToUpdate.length
    ).then(() =>
      prepareLineItemsUpdateStep({
        itemsToUpdate,
        variants,
        calculatedPriceSets: normalizedPriceSets,
        unitPriceAdditions,
      })
    )

    const itemIdsToRemove = transform({ itemsToRemove }, ({ itemsToRemove }) =>
      itemsToRemove.map(({ item_id }) => item_id)
    )

    when(
      "should-remove-line-items",
      { itemIdsToRemove },
      ({ itemIdsToRemove }) => !!itemIdsToRemove.length
    ).then(() => {
      deleteLineItemsStep(itemIdsToRemove)
    })

    when(
      "should-update-line-items",
      { preparedUpdates },
      ({ preparedUpdates }) => !!preparedUpdates?.length
    ).then(() => {
      updateLineItemsStep({
        id: cart.id,
        items: transform(
          { preparedUpdates },
          ({ preparedUpdates }) => preparedUpdates ?? []
        ),
      })
    })

    const hasChanges = transform(
      { itemsToUpdate, itemsToRemove },
      ({ itemsToUpdate, itemsToRemove }) =>
        itemsToUpdate.length > 0 || itemsToRemove.length > 0
    )

    when(
      "should-refresh-cart-after-batch-update",
      { hasChanges },
      ({ hasChanges }) => hasChanges
    ).then(() => {
      refreshCartItemsWorkflow.runAsStep({
        input: {
          cart_id: input.cart_id,
          additional_data: input.additional_data,
        },
      })

      emitEventStep({
        eventName: CartWorkflowEvents.UPDATED,
        data: { id: input.cart_id },
      })
    })

    releaseLockStep({
      key: input.cart_id,
    })

    return new WorkflowResponse(void 0, {
      hooks: [validate, setPricingContext, setUnitPriceAdditions] as const,
    })
  }
)
