import { ScanText } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { Button, Input, clx, toast } from "@medusajs/ui"
import { KeyboardEvent, useEffect, useRef, useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { Form } from "../../../../../components/common/form"
import { RouteDrawer, useRouteModal } from "../../../../../components/modals"
import { KeyboundForm } from "../../../../../components/utilities/keybound-form"
import { useUpdateProductVariant } from "../../../../../hooks/api/products"
import { CodeField, takenCode } from "./taken-code"

type Codes = Record<CodeField, string>

export const VariantCodeForm = ({
  productId,
  variant,
  isSku,
}: {
  productId: string
  variant: HttpTypes.AdminProductVariant
  isSku: boolean
}) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()

  // What the drawer opened on: an EAN or a UPC shows only when it had a value.
  const [saved] = useState<Codes>(() => ({
    sku: variant.sku ?? "",
    barcode: variant.barcode ?? "",
    ean: variant.ean ?? "",
    upc: variant.upc ?? "",
  }))
  const fields: CodeField[] = isSku
    ? ["sku"]
    : [
        "barcode",
        ...(["ean", "upc"] as const).filter((field) => !!saved[field]),
      ]

  const form = useForm<Codes>({ defaultValues: saved })
  const { setFocus } = form
  const first = fields[0]

  // Selected, so what a scanner types replaces it.
  useEffect(() => {
    setFocus(first, { shouldSelect: true })
  }, [setFocus, first])

  const { mutateAsync, isPending } = useUpdateProductVariant(
    productId,
    variant.id
  )
  // A scanner can send two Enters before the first save shows as pending.
  const isSaving = useRef(false)

  const handleSubmit = form.handleSubmit(async (values) => {
    if (isSaving.current) {
      return
    }

    // Null, not "": two products can both have no code, never the same one.
    const changes = Object.fromEntries(
      fields
        .map((field) => [field, values[field].trim() || null] as const)
        .filter(([field, code]) => code !== (saved[field] || null))
    )

    if (!Object.keys(changes).length) {
      handleSuccess("../")
      return
    }

    isSaving.current = true
    try {
      await mutateAsync(changes)
    } catch (e) {
      isSaving.current = false
      const message = (e as Error).message
      const taken = takenCode(message)

      if (!taken || !fields.includes(taken)) {
        toast.error(message)
        return
      }

      form.setError(taken, {
        type: "taken",
        message:
          taken === "sku"
            ? t("products.page.variants.skuTaken")
            : t("products.page.variants.barcodeTaken"),
      })
      setFocus(taken, { shouldSelect: true })
      return
    }

    toast.success(
      isSku
        ? t("products.page.variants.skuSaved")
        : t("products.page.variants.barcodeSaved")
    )
    handleSuccess("../")
  })

  // Enter saves here, as a scanner sends one after each code.
  const saveOnEnter = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault()
      void handleSubmit()
    }
  }

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm
        onSubmit={handleSubmit}
        onKeyDown={saveOnEnter}
        className="flex flex-1 flex-col overflow-hidden"
      >
        <RouteDrawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          {fields.map((name) => (
            <Form.Field
              key={name}
              control={form.control}
              name={name}
              render={({ field }) => (
                <Form.Item>
                  <Form.Label>{t(`fields.${name}`)}</Form.Label>
                  <div className="relative">
                    {name !== "sku" && (
                      <ScanText className="text-ui-fg-muted pointer-events-none absolute left-2.5 top-1/2 z-[1] -translate-y-1/2" />
                    )}
                    <Form.Control>
                      <Input
                        {...field}
                        autoComplete="off"
                        className={clx(name !== "sku" && "pl-9")}
                      />
                    </Form.Control>
                  </div>
                  {name === "barcode" && (
                    <Form.Hint>
                      {t("products.page.variants.barcodeHint")}
                    </Form.Hint>
                  )}
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />
          ))}
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteDrawer.Close asChild>
              <Button size="small" variant="secondary">
                {t("actions.cancel")}
              </Button>
            </RouteDrawer.Close>
            <Button size="small" type="submit" isLoading={isPending}>
              {t("actions.save")}
            </Button>
          </div>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  )
}
