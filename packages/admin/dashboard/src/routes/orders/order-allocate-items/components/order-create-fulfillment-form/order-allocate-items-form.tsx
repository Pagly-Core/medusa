import { zodResolver } from "@hookform/resolvers/zod"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import * as zod from "zod"

import {
  AdminOrder,
  AdminInventoryItem,
  AdminOrderLineItem,
} from "@medusajs/types"
import {
  Alert,
  Button,
  Heading,
  Input,
  isUnread,
  Select,
  toast,
} from "@medusajs/ui"
import { useForm, useWatch } from "react-hook-form"

import { Form } from "../../../../../components/common/form"
import {
  RouteFocusModal,
  useRouteModal,
} from "../../../../../components/modals"
import { KeyboundForm } from "../../../../../components/utilities/keybound-form"
import { ordersQueryKeys } from "../../../../../hooks/api/orders"
import { useCreateReservationItem } from "../../../../../hooks/api/reservations"
import { useStockLocations } from "../../../../../hooks/api/stock-locations"
import { multiplyDecimal } from "../../../../../lib/number-helper"
import { getFulfillableQuantity } from "../../../../../lib/order-item"
import { queryClient } from "../../../../../lib/query-client"
import { AllocateItemsSchema } from "./constants"
import { OrderAllocateItemsItem } from "./order-allocate-items-item"
import { checkInventoryKit } from "./utils"
import { useDocumentDirection } from "../../../../../hooks/use-document-direction"
import { ExtendedVariant } from "../../../../product-variants/product-variant-detail/constants"

/**
 * This extended type is based on expanded fields in packages/admin/dashboard/src/routes/orders/order-allocate-items/order-allocate-items.tsx
 */
export type ExtendedLineItem = AdminOrderLineItem & {
  variant?: ExtendedVariant
}

type OrderAllocateItemsFormProps = {
  order: AdminOrder
}

type AllocateItemsSchemaType = zod.infer<typeof AllocateItemsSchema>
type QuantityField = `quantity.${string}-${string}`

export function OrderAllocateItemsForm({ order }: OrderAllocateItemsFormProps) {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const direction = useDocumentDirection()
  const [filterTerm, setFilterTerm] = useState("")

  const { mutateAsync: allocateItems, isPending: isMutating } =
    useCreateReservationItem()

  const itemsToAllocate = useMemo(
    () =>
      (order.items as ExtendedLineItem[]).filter(
        (item) =>
          item.variant?.manage_inventory &&
          item.variant?.inventory?.length &&
          item.quantity - item.detail.fulfilled_quantity > 0
      ),
    [order.items]
  )

  const filteredItems = useMemo(() => {
    return itemsToAllocate.filter(
      (i) =>
        i.variant_title?.toLowerCase().includes(filterTerm) ||
        i.product_title?.toLowerCase().includes(filterTerm)
    )
  }, [itemsToAllocate, filterTerm])

  // TODO - empty state UI
  // const noItemsToAllocate = !itemsToAllocate.length

  const form = useForm<AllocateItemsSchemaType>({
    defaultValues: {
      location_id: "",
      quantity: defaultAllocations(itemsToAllocate),
    },
    resolver: zodResolver(AllocateItemsSchema),
  })

  const { stock_locations = [] } = useStockLocations()

  // Pagly: the quantities that ask for more than the location has available.
  const askingTooMuch = (payload: (string | number)[][], locationId: string) =>
    payload.filter(([itemId, inventoryId, quantity]) => {
      const inventory = itemsToAllocate
        .find((i) => i.id === itemId)
        ?.variant?.inventory?.find((i) => i.id === inventoryId)
      const level = inventory?.location_levels?.find(
        (l) => l.location_id === locationId
      )

      return !!level && (level.available_quantity ?? 0) < Number(quantity)
    })

  // Pagly: the quantities that ask for more than the order still needs.
  const pastTheOrder = (payload: (string | number)[][]) =>
    payload.filter(([itemId, inventoryId, quantity]) => {
      const item = itemsToAllocate.find((i) => i.id === itemId)
      const perUnit =
        item?.variant?.inventory_items?.find(
          (i) => i.inventory_item_id === inventoryId
        )?.required_quantity ?? 1

      return (
        !!item &&
        Number(quantity) > multiplyDecimal(getFulfillableQuantity(item), perUnit)
      )
    })

  // Pagly: the quantities at fault are marked in their rows, all of them
  // shown, and the first one takes the focus once it is on the page.
  const [wrong, setWrong] = useState<QuantityField[]>([])
  const refuseQuantities = (lines: (string | number)[][], message: string) => {
    const fields = lines.map(
      ([itemId, inventoryId]) =>
        `quantity.${itemId}-${inventoryId}` as QuantityField
    )
    form.setError("root.quantityNotAllocated", { type: "manual", message })
    fields.forEach((field) => form.setError(field, { type: "manual" }))
    setFilterTerm("")
    setWrong(fields)
  }

  useEffect(() => {
    if (wrong.length) {
      form.setFocus(wrong[0])
    }
  }, [wrong])

  const handleSubmit = form.handleSubmit(async (data) => {
    if (!data.location_id) {
      form.setError(
        "location_id",
        { type: "manual", message: t("orders.fulfillment.error.noLocation") },
        { shouldFocus: true }
      )
      return
    }

    try {
      const payload = Object.entries(data.quantity)
        .filter(([key]) => !key.endsWith("-"))
        .map(([key, quantity]) => [...key.split("-"), quantity])

      // Pagly: a line at 0 is left as it is, not sent; with every line at 0 there is nothing to do.
      // A kit goes whole: a part at 0 beside others is sent as 0, so the kit can't leave without it.
      const wanted = new Set(
        payload
          .filter((d) => d[2] === "" || Number(d[2]) !== 0)
          .map(([itemId]) => itemId)
      )
      const asked = payload.filter(([itemId]) => wanted.has(itemId))
      const empty = asked.length
        ? asked.filter((d) => d[2] === "" || Number(d[2]) < 0)
        : payload
      if (empty.length) {
        refuseQuantities(
          empty,
          t("orders.allocateItems.error.quantityNotAllocated")
        )

        return
      }

      const past = pastTheOrder(asked)
      if (past.length) {
        refuseQuantities(past, t("orders.allocateItems.error.pastTheOrder"))

        return
      }

      const tooMuch = askingTooMuch(asked, data.location_id)
      if (tooMuch.length) {
        refuseQuantities(
          tooMuch,
          t("orders.allocateItems.error.notEnoughStock")
        )

        return
      }

      const promises = asked.map(([itemId, inventoryId, quantity]) =>
        allocateItems({
          location_id: data.location_id,
          inventory_item_id: inventoryId as string,
          line_item_id: itemId as string,
          quantity: Number(quantity),
        })
          .then(() => ({ success: true, inventory_item_id: inventoryId }))
          .catch(() => ({ success: false, inventory_item_id: inventoryId }))
      )

      /**
       * TODO: we should have bulk endpoint for this so this is executed in a workflow and can be reverted
       */
      const results = await Promise.all(promises)

      // invalidate order details so we get new item.variant.inventory items
      await queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.details(),
      })

      handleSuccess(`/orders/${order.id}`)

      if (results.some((r) => !r.success)) {
        const failedItems = results
          .filter((r) => !r.success)
          .map((r) => r.inventory_item_id)
          .join(", ")

        toast.error(t("general.error"), {
          description: t("orders.allocateItems.toast.error", {
            items: failedItems,
          }),
        })
      }
    } catch (e) {
      toast.error(t("general.error"), {
        description:
          e instanceof Error ? e.message : t("errorBoundary.defaultTitle"),
      })
    }
  })

  const onQuantityChange = (
    inventoryItem: AdminInventoryItem,
    lineItem: ExtendedLineItem,
    hasInventoryKit: boolean,
    value: number | null,
    isRoot?: boolean
  ) => {
    const key =
      isRoot && hasInventoryKit
        ? `quantity.${lineItem.id}-`
        : `quantity.${lineItem.id}-${inventoryItem.id}`

    form.setValue(key as keyof AllocateItemsSchemaType, `${value ?? ""}`)

    if (hasInventoryKit && !isRoot) {
      // changed subitem in the kit -> we need to set parent to "-"
      form.resetField(`quantity.${lineItem.id}-`, { defaultValue: "" })
    }

    // Pagly: a text that couldn't be read says nothing about its parts.
    if (hasInventoryKit && isRoot && !isUnread(value)) {
      // changed root -> we need to set items to parent quantity x required_quantity

      const item = itemsToAllocate.find((i) => i.id === lineItem.id)

      item?.variant?.inventory_items?.forEach((ii, ind: number) => {
        const num = value || 0
        const inventory = item.variant?.inventory?.[ind]
        const requiredQuantity = multiplyDecimal(num, ii.required_quantity ?? 1)

        form.setValue(
          `quantity.${lineItem.id}-${inventory?.id}`,
          requiredQuantity
        )
      })
    }

    form.clearErrors("root.quantityNotAllocated")
    form.clearErrors("quantity")
  }

  const selectedLocationId = useWatch({
    name: "location_id",
    control: form.control,
  })

  useEffect(() => {
    if (selectedLocationId) {
      form.setValue("quantity", defaultAllocations(itemsToAllocate))
      // Pagly: what was said is about the other location's stock.
      form.clearErrors("root.quantityNotAllocated")
      form.clearErrors("quantity")
    }
  }, [selectedLocationId])

  const allocationError =
    form.formState.errors?.root?.quantityNotAllocated?.message

  return (
    <RouteFocusModal.Form form={form}>
      <KeyboundForm
        onSubmit={handleSubmit}
        className="flex h-full flex-col overflow-hidden"
      >
        <RouteFocusModal.Header />
        <RouteFocusModal.Body className="flex h-full w-full flex-col items-center divide-y overflow-y-auto">
          <div className="flex size-full flex-col items-center overflow-auto p-16">
            <div className="flex w-full max-w-[736px] flex-col justify-center px-2 pb-2">
              <div className="flex flex-col gap-8 divide-y divide-dashed">
                <Heading>{t("orders.allocateItems.title")}</Heading>
                <div className="flex-1 divide-y divide-dashed pt-8">
                  <Form.Field
                    control={form.control}
                    name="location_id"
                    render={({ field: { onChange, ref, ...field } }) => {
                      return (
                        <Form.Item>
                          <div className="flex items-center gap-3">
                            <div className="flex-1">
                              <Form.Label>{t("fields.location")}</Form.Label>
                              <Form.Hint>
                                {t("orders.allocateItems.locationDescription")}
                              </Form.Hint>
                            </div>
                            <div className="flex-1">
                              <Form.Control>
                                <Select
                                  dir={direction}
                                  onValueChange={onChange}
                                  {...field}
                                >
                                  <Select.Trigger
                                    className="bg-ui-bg-base"
                                    ref={ref}
                                  >
                                    <Select.Value />
                                  </Select.Trigger>
                                  <Select.Content>
                                    {stock_locations.map((l) => (
                                      <Select.Item key={l.id} value={l.id}>
                                        {l.name}
                                      </Select.Item>
                                    ))}
                                  </Select.Content>
                                </Select>
                              </Form.Control>
                            </div>
                          </div>
                          <Form.ErrorMessage />
                        </Form.Item>
                      )
                    }}
                  />

                  <Form.Item className="mt-8 pt-8">
                    <div className="flex flex-row items-center">
                      <div className="flex-1">
                        <Form.Label>
                          {t("orders.allocateItems.itemsToAllocate")}
                        </Form.Label>
                        <Form.Hint>
                          {t("orders.allocateItems.itemsToAllocateDesc")}
                        </Form.Hint>
                      </div>
                      <div className="flex-1">
                        <Input
                          value={filterTerm}
                          onChange={(e) => setFilterTerm(e.target.value)}
                          placeholder={t("orders.allocateItems.search")}
                          autoComplete="off"
                          type="search"
                        />
                      </div>
                    </div>

                    {allocationError && (
                      <Alert className="mb-4" role="alert" variant="error">
                        {allocationError}
                      </Alert>
                    )}

                    <div className="flex flex-col gap-y-1">
                      {filteredItems.map((item) => (
                        <OrderAllocateItemsItem
                          key={item.id}
                          form={form}
                          item={item}
                          locationId={selectedLocationId}
                          onQuantityChange={onQuantityChange}
                        />
                      ))}
                    </div>
                  </Form.Item>
                </div>
              </div>
            </div>
          </div>
        </RouteFocusModal.Body>
        <RouteFocusModal.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteFocusModal.Close asChild>
              <Button size="small" variant="secondary">
                {t("actions.cancel")}
              </Button>
            </RouteFocusModal.Close>
            <Button
              size="small"
              type="submit"
              isLoading={isMutating}
            >
              {t("orders.allocateItems.action")}
            </Button>
          </div>
        </RouteFocusModal.Footer>
      </KeyboundForm>
    </RouteFocusModal.Form>
  )
}

function defaultAllocations(items: ExtendedLineItem[]) {
  const ret: Record<string, string> = {}

  items.forEach((item) => {
    const hasInventoryKit =
      item.variant?.inventory_items &&
      checkInventoryKit(item as Parameters<typeof checkInventoryKit>[0])

    ret[
      hasInventoryKit
        ? `${item.id}-`
        : `${item.id}-${item.variant?.inventory?.[0].id}`
    ] = ""

    if (hasInventoryKit) {
      item.variant?.inventory?.forEach((i) => {
        ret[`${item.id}-${i.id}`] = ""
      })
    }
  })

  return ret
}
