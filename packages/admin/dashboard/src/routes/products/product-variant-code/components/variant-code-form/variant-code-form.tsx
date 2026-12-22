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
import {
  createScanEntry,
  isCharacter,
  isScanEnd,
  takeEarlyKeys,
} from "../../../../../lib/scan"
import {
  CODE_FIELDS,
  variantCodes,
} from "../../../product-detail/product-facts"
import { placeCode } from "./place-code"
import { CodeField, takenCode } from "./taken-code"

type Codes = Record<CodeField, string>

/** Sooner than this, a press is a scanner's second Enter or a double click. */
const ANSWER_MS = 500

/** More digits than any EAN, UPC or GTIN has: two of them together, maybe. */
const LONG_CODE = /^\d{15,}$/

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

  // The fields each one's code is saved in: the page shows a code saved in two
  // fields once, and so does the edit.
  const savedIn = useRef<Partial<Record<CodeField, CodeField[]>>>({})
  const getSavedIn = (field: CodeField): CodeField[] =>
    (savedIn.current[field] ??=
      isSku || !opened[field]
        ? [field]
        : CODE_FIELDS.filter((other) => opened[other] === opened[field]))

  const [entry] = useState(createScanEntry<HTMLInputElement>)
  const form = useForm<Codes>({ defaultValues: opened })
  const formRef = useRef<HTMLFormElement>(null)
  /** The field last used, and whether a click has selected its text already. */
  const current = useRef<{ field: CodeField; isClicked: boolean }>({
    field: first,
    isClicked: false,
  })

  // Not the form's own setFocus: it waits a tick, and a key can come before it.
  const getInput = useCallback((field: CodeField) => {
    const input = formRef.current?.elements.namedItem(field)
    return input instanceof HTMLInputElement ? input : null
  }, [])

  const select = useCallback(
    (field: CodeField) => {
      const input = getInput(field)
      input?.focus()
      input?.select()
      current.current = { field, isClicked: false }
    },
    [getInput]
  )

  // A new message each time, in place of the last one: one that is on its way
  // out can't be used again.
  const lastNotSaved = useRef<string | number>()
  const clearNotSaved = useCallback(() => {
    // With no message to name, it would clear everybody's.
    if (lastNotSaved.current !== undefined) {
      toast.dismiss(lastNotSaved.current)
    }
  }, [])
  const sayNotSaved = useCallback(
    (message: string) => {
      clearNotSaved()
      lastNotSaved.current = toast.error(message)
    },
    [clearNotSaved]
  )

  /** When it said why it didn't save, until something else is entered: the next
   * press saves what the field shows. */
  const askedAt = useRef<number | null>(null)

  const early = t("products.page.variants.codeEarly")
  useEffect(() => {
    select(first)

    const keys = takeEarlyKeys()
    if (keys !== "none") {
      askedAt.current = performance.now()
      sayNotSaved(early)
    }
    if (keys === "coming") {
      entry.cut()
    }
  }, [select, first, sayNotSaved, early, entry])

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

    let isBarcodeFree = !isSku && !codes.barcode
    const placed = fields
      .filter((field) => codes[field] !== stored.current[field])
      .map((field) => {
        const from = getSavedIn(field)
        const to = placeCode(codes[field], from, isBarcodeFree)
        isBarcodeFree &&= !to.includes("barcode")
        return { field, code: codes[field], from, to }
      })

    if (!placed.length) {
      handleSaved()
      return
    }

    // Null, not "": two products can both have no code, never the same one.
    const changes = Object.fromEntries([
      ...placed.flatMap(({ from }) => from.map((name) => [name, null])),
      ...placed.flatMap(({ to, code }) =>
        to.map((name) => [name, code || null])
      ),
    ])

    // These run only while the drawer is open.
    mutate(changes, {
      onSuccess: () => {
        stored.current = codes
        placed.forEach(({ field, to }) => (savedIn.current[field] = to))
        toast.success(
          isSku
            ? t("products.page.variants.skuSaved")
            : t("products.page.variants.barcodeSaved")
        )
        handleSaved()
      },
      onError: (error) => {
        const taken = takenCode(error.message)
        handleRefused(placed.find(({ to }) => taken && to.includes(taken)))
      },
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

  const handleRefused = (taken?: { field: CodeField; code: string }) => {
    if (saveNext()) {
      return
    }

    saving.current = null

    if (!taken) {
      sayNotSaved(t("products.page.variants.codeNotSaved"))
      return
    }

    // The next code is on its way in: moving the focus or the selection now
    // would cut it in two.
    if (isEdited.current) {
      toast.error(t("products.page.variants.codeTaken", { code: taken.code }))
      return
    }

    form.setError(taken.field, {
      type: "taken",
      message: isSku
        ? t("products.page.variants.skuTaken")
        : t("products.page.variants.barcodeTaken"),
    })
    if (taken.field !== current.current.field) {
      select(taken.field)
    }
  }

  const handleSubmit = (at: number) => {
    const isAnswer = askedAt.current !== null
    if (askedAt.current !== null && at - askedAt.current < ANSWER_MS) {
      entry.clear()
      return
    }

    const reading = entry.read()
    entry.clear()
    if (reading.kind === "scan") {
      // On screen at once, for its text to be selected.
      flushSync(() =>
        form.setValue(reading.input.name as CodeField, reading.code)
      )
    }

    const values = form.getValues()
    const codes = { ...opened }
    fields.forEach((name) => (codes[name] = values[name].trim()))

    const long = fields.find(
      (field) =>
        field !== "sku" &&
        codes[field] !== stored.current[field] &&
        LONG_CODE.test(codes[field])
    )
    const isUnsure = reading.kind === "unsure"
    const isAsking = !isAnswer && (isUnsure || !!long)

    // Selected at once, not with the answer: what is typed next replaces it,
    // whenever the answer comes.
    select((isAsking && !isUnsure && long) || current.current.field)

    if (isAsking) {
      askedAt.current = at
      sayNotSaved(
        isUnsure
          ? t("products.page.variants.codeUnsure")
          : t("products.page.variants.codeLong")
      )
      return
    }

    askedAt.current = null
    isEdited.current = false
    clearNotSaved()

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
  const handleKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    const { nativeEvent: key, target: input } = event
    if (!(input instanceof HTMLInputElement) || key.isComposing) {
      return
    }

    if (!isScanEnd(key)) {
      if (isCharacter(key)) {
        isEdited.current = true
        askedAt.current = null
      }
      entry.press(key, input)
      return
    }

    // Somebody's Tab goes to the next field.
    if (key.key === "Tab" && entry.read().kind === "typed") {
      return
    }

    event.preventDefault()
    if (!key.repeat) {
      handleSubmit(key.timeStamp)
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
        onSubmit={(event) => handleSubmit(event.nativeEvent.timeStamp)}
        onKeyDown={handleKeyDown}
        onInput={(event) => entry.input(event.target as HTMLInputElement)}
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
                          askedAt.current = null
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
