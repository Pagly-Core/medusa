import { ScanText } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { Button, Input, clx, toast } from "@medusajs/ui"
import { KeyboardEvent, useCallback, useEffect, useRef, useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { Form } from "../../../../../components/common/form"
import { RouteDrawer, useRouteModal } from "../../../../../components/modals"
import { KeyboundForm } from "../../../../../components/utilities/keybound-form"
import { useUpdateProductVariant } from "../../../../../hooks/api/products"
import { variantCodes } from "../../../product-detail/product-facts"
import { dropKeysUntilPause } from "./drop-keys-until-pause"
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
  const [opened] = useState<Codes>(() => ({
    sku: variant.sku ?? "",
    barcode: variant.barcode ?? "",
    ean: variant.ean ?? "",
    upc: variant.upc ?? "",
  }))
  const fields: CodeField[] = isSku
    ? ["sku"]
    : [
        "barcode",
        ...(["ean", "upc"] as const).filter((field) => !!opened[field]),
      ]

  const form = useForm<Codes>({ defaultValues: opened })

  // The field of the code the page shows: a scan replaces it, never adds another.
  const [first] = useState<CodeField>(() =>
    isSku ? "sku" : variantCodes(variant)[0]?.field ?? "barcode"
  )
  const current = useRef(first)

  // Not the form's own setFocus: it waits a tick, and a key can come before it.
  const formRef = useRef<HTMLFormElement>(null)
  const select = useCallback((name: CodeField) => {
    const input = formRef.current?.elements.namedItem(name)
    if (input instanceof HTMLInputElement) {
      input.focus()
      input.select()
    }
  }, [])

  const notSaved = t("products.page.variants.codeNotSaved")

  // Selected, so what a scanner types replaces it. A scan that began before the
  // drawer opened would leave only its end here, so its keys are dropped.
  useEffect(() => {
    select(first)
    return dropKeysUntilPause(() => toast.error(notSaved))
  }, [select, first, notSaved])

  const { mutate, isPending } = useUpdateProductVariant(productId, variant.id)

  const stored = useRef(opened)
  /** The codes being saved. They stay here once saved, as the drawer closes. */
  const saving = useRef<Codes | null>(null)
  /** The codes to save after those: a scan can end before the last one's answer. */
  const next = useRef<Codes | null>(null)

  const isSame = (a: Codes, b: Codes) =>
    fields.every((field) => a[field] === b[field])

  const save = (codes: Codes) => {
    saving.current = codes

    // Null, not "": two products can both have no code, never the same one.
    const changes = Object.fromEntries(
      fields
        .map((field) => [field, codes[field].trim() || null] as const)
        .filter(([field, code]) => code !== (stored.current[field] || null))
    )

    if (!Object.keys(changes).length) {
      handleSaved(codes)
      return
    }

    // These run only while the drawer is open.
    mutate(changes, {
      onSuccess: () => {
        stored.current = Object.fromEntries(
          Object.entries(codes).map(([field, code]) => [field, code.trim()])
        ) as Codes
        toast.success(
          isSku
            ? t("products.page.variants.skuSaved")
            : t("products.page.variants.barcodeSaved")
        )
        handleSaved(codes)
      },
      onError: (error) => handleRefused(codes, error.message),
    })
  }

  const saveNext = () => {
    const codes = next.current
    next.current = null
    if (codes) {
      save(codes)
    }
    return !!codes
  }

  const handleSaved = (codes: Codes) => {
    if (saveNext()) {
      return
    }

    // The next code is on its way in: it stays open for it.
    if (!isSame(form.getValues(), codes)) {
      saving.current = null
      return
    }

    handleSuccess("../")
  }

  const handleRefused = (codes: Codes, message: string) => {
    if (saveNext()) {
      return
    }

    saving.current = null
    const taken = takenCode(message)

    if (!taken || !fields.includes(taken)) {
      toast.error(notSaved)
      return
    }

    // The next code is on its way in: moving the focus or the selection now
    // would cut it in two.
    if (!isSame(form.getValues(), codes)) {
      toast.error(
        t("products.page.variants.codeTaken", { code: codes[taken].trim() })
      )
      return
    }

    form.setError(taken, {
      type: "taken",
      message:
        taken === "sku"
          ? t("products.page.variants.skuTaken")
          : t("products.page.variants.barcodeTaken"),
    })
    if (taken !== current.current) {
      select(taken)
    }
  }

  const handleSubmit = () => {
    const codes = { ...form.getValues() }

    // Selected at once, not with the answer: the next scan replaces it whole,
    // whenever the answer comes.
    select(current.current)

    if (!saving.current) {
      save(codes)
      return
    }

    // A scanner can send two Enters: the second asks for the same codes.
    next.current = isSame(codes, saving.current) ? null : codes
  }

  // Enter saves here, as a scanner sends one after each code.
  const saveOnEnter = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault()
      handleSubmit()
    }
  }

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm
        ref={formRef}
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
                        onFocus={() => {
                          current.current = name
                        }}
                        onChange={(event) => {
                          form.clearErrors(name)
                          field.onChange(event)
                        }}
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
