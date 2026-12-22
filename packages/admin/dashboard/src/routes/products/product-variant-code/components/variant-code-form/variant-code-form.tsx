import { ScanText } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { Button, Input, clx, toast } from "@medusajs/ui"
import {
  KeyboardEvent,
  MouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react"
import { flushSync } from "react-dom"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { Form } from "../../../../../components/common/form"
import { RouteDrawer, useRouteModal } from "../../../../../components/modals"
import { KeyboundForm } from "../../../../../components/utilities/keybound-form"
import { useUpdateProductVariant } from "../../../../../hooks/api/products"
import { createBurst, dropEarlyKeys } from "../../../../../lib/scan"
import {
  CODE_FIELDS,
  variantCodes,
} from "../../../product-detail/product-facts"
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
  const [shown] = useState(() => variantCodes(variant).map((c) => c.field))
  const fields: CodeField[] = isSku
    ? ["sku"]
    : [...new Set(["barcode", ...shown] as const)]

  // The field of the code the page shows: a scan replaces it, never adds another.
  const first = isSku ? "sku" : shown[0] ?? "barcode"

  // The page shows a code saved in two fields once, and so does the edit: it
  // replaces it in both.
  const savedIn = (field: CodeField): CodeField[] =>
    isSku || !opened[field]
      ? [field]
      : CODE_FIELDS.filter((other) => opened[other] === opened[field])

  const form = useForm<Codes>({ defaultValues: opened })
  const formRef = useRef<HTMLFormElement>(null)
  /** The field last used, and whether a click has selected its text already. */
  const current = useRef<{ field: CodeField; isClicked: boolean }>({
    field: first,
    isClicked: false,
  })

  // Not the form's own setFocus: it waits a tick, and a key can come before it.
  const select = useCallback((field: CodeField) => {
    const input = formRef.current?.elements.namedItem(field)
    if (input instanceof HTMLInputElement) {
      input.focus()
      input.select()
      current.current = { field, isClicked: false }
    }
  }, [])

  const notSaved = t("products.page.variants.codeNotSaved")

  useEffect(() => {
    select(first)
    return dropEarlyKeys(() => toast.error(notSaved))
  }, [select, first, notSaved])

  const { mutate, isPending } = useUpdateProductVariant(productId, variant.id)

  const stored = useRef(opened)
  /** The codes being saved. They stay here once saved, as the drawer closes. */
  const saving = useRef<Codes | null>(null)
  /** The codes to save after those: a scan can end before the last one's answer. */
  const next = useRef<Codes | null>(null)
  /** Whether something came into a field since the last save was asked for. */
  const isEdited = useRef(false)

  const save = (codes: Codes) => {
    saving.current = codes

    // Null, not "": two products can both have no code, never the same one.
    const changes = Object.fromEntries(
      fields
        .filter((field) => codes[field] !== stored.current[field])
        .flatMap((field) =>
          savedIn(field).map((name) => [name, codes[field] || null])
        )
    )

    if (!Object.keys(changes).length) {
      handleSaved()
      return
    }

    // These run only while the drawer is open.
    mutate(changes, {
      onSuccess: () => {
        stored.current = codes
        toast.success(
          isSku
            ? t("products.page.variants.skuSaved")
            : t("products.page.variants.barcodeSaved")
        )
        handleSaved()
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

  const handleSaved = () => {
    if (saveNext()) {
      return
    }

    // The next code is on its way in: it stays open for it.
    if (isEdited.current) {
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
    const field = fields.find((name) => taken && savedIn(name).includes(taken))

    if (!field) {
      toast.error(notSaved)
      return
    }

    // The next code is on its way in: moving the focus or the selection now
    // would cut it in two.
    if (isEdited.current) {
      toast.error(t("products.page.variants.codeTaken", { code: codes[field] }))
      return
    }

    form.setError(field, {
      type: "taken",
      message: isSku
        ? t("products.page.variants.skuTaken")
        : t("products.page.variants.barcodeTaken"),
    })
    if (field !== current.current.field) {
      select(field)
    }
  }

  const handleSubmit = () => {
    const values = form.getValues()
    const codes = { ...opened }
    fields.forEach((field) => (codes[field] = values[field].trim()))

    // Selected at once, not with the answer: what is typed next replaces it,
    // whenever the answer comes.
    select(current.current.field)
    isEdited.current = false

    if (!saving.current) {
      save(codes)
      return
    }

    // A scanner can send two Enters: the second asks for the same codes.
    const asked = saving.current
    const isSame = fields.every((field) => codes[field] === asked[field])
    next.current = isSame ? null : codes
  }

  // A scan replaces the field's code, wherever the caret is. Typing edits it,
  // and its Enter saves.
  const [burst] = useState(createBurst)
  const handleKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    const step = burst.push(event.nativeEvent)
    if (!(event.target instanceof HTMLInputElement)) {
      return
    }

    if (step.kind === "character") {
      isEdited.current = true
    } else if (step.kind === "code") {
      event.preventDefault()
      const field = event.target.name as CodeField
      // On screen at once, for its text to be selected.
      flushSync(() => form.setValue(field, step.code))
      handleSubmit()
    } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault()
      if (!event.repeat) {
        handleSubmit()
      }
    }
  }

  // The first click selects the code, to be replaced; the second one places the
  // caret, to edit it.
  const handleClick = (event: MouseEvent<HTMLInputElement>) => {
    if (!current.current.isClicked) {
      event.currentTarget.select()
      current.current.isClicked = true
    }
  }

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm
        ref={formRef}
        onSubmit={handleSubmit}
        onKeyDown={handleKeyDown}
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
                          current.current = { field: name, isClicked: false }
                        }}
                        onClick={handleClick}
                        onChange={(event) => {
                          isEdited.current = true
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
