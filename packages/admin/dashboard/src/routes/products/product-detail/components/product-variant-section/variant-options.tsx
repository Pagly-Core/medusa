import { Plus, PlusMini, XMark, XMarkMini } from "@medusajs/icons"
import { clx, IconButton, Text, toast } from "@medusajs/ui"
import {
  ClipboardEvent,
  ComponentPropsWithoutRef,
  KeyboardEvent,
  useMemo,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"

import { isColourOption } from "../../../../../lib/colour-swatches"
import { useTyping, VariantCard } from "../../use-variant-draft"
import {
  addOption,
  addValues,
  dropOption,
  DraftOption,
  DraftValue,
  MAX_VARIANTS,
  nextValues,
  renameValue,
  splitValues,
  titleOption,
  typedValues,
  VariantDraft,
} from "../../variant-draft"
import { Swatch } from "./variant-swatch"

/** 16px on a phone: a smaller field makes it zoom in. */
export const FIELD =
  "border-ui-border-base bg-ui-bg-base text-ui-fg-base placeholder:text-ui-fg-muted h-11 min-w-0 rounded-md border px-2.5 text-[16px] leading-5 outline-none focus-visible:shadow-borders-focus aria-[invalid=true]:border-ui-tag-red-icon aria-[invalid=true]:bg-ui-tag-red-bg md:h-[30px] md:text-[13px]"

const CHIP =
  "txt-compact-small inline-flex h-10 items-center gap-x-1.5 whitespace-nowrap rounded-md border px-2.5 md:h-[30px]"

/** The product's options over the rows they make: each takes more values where it is. */
export const VariantOptions = ({ card }: { card: VariantCard }) => {
  const { t } = useTranslation()
  const { draft } = card
  const joining = draft.options.find(
    (option) => option.isNew && option.values.length
  )

  return (
    <div data-part="variant-options" className="flex flex-col gap-y-2.5">
      {draft.options.map((option) => (
        <OptionRow key={option.id} card={card} option={option} />
      ))}
      {joining && (
        <Text size="small" className="text-ui-fg-subtle">
          {t("products.page.variants.currentTake", {
            count: card.variants.length,
            value: joining.values[0].text,
          })}
        </Text>
      )}
      <div>
        <button
          type="button"
          onClick={() => card.change(addOption(draft))}
          className="txt-compact-small-plus text-ui-fg-interactive hover:text-ui-fg-interactive-hover inline-flex min-h-10 items-center gap-x-1.5 md:min-h-0"
        >
          <Plus />
          {t("products.page.variants.anotherOption")}
        </button>
      </div>
    </div>
  )
}

const OptionRow = ({
  card,
  option,
}: {
  card: VariantCard
  option: DraftOption
}) => {
  const { t } = useTranslation()
  const { draft, problems } = card
  const row = useRef<HTMLDivElement>(null)
  const isOpen =
    card.adding === option.id || (!!option.isNew && !option.values.length)
  const word =
    option.title.trim().toLowerCase() || t("products.page.variants.value")
  const add = t("products.page.variants.addValue", { option: word })
  const lacksTitle = !!problems?.titles.includes(option.id)
  const lacksValues = !!problems?.values.includes(option.id)
  const error = lacksTitle
    ? option.title.trim()
      ? t("products.page.variants.optionTaken")
      : t("products.page.variants.optionMissing")
    : lacksValues
    ? t("products.page.variants.valueMissing")
    : card.full === option.id
    ? t("products.page.variants.tooMany", { count: MAX_VARIANTS })
    : null
  const focusField = () =>
    row.current?.querySelector<HTMLInputElement>("[data-value-field]")?.focus()

  return (
    <div
      ref={row}
      className="grid grid-cols-1 items-start gap-x-2 gap-y-1 md:grid-cols-[110px_minmax(0,1fr)]"
    >
      {option.isNew ? (
        <input
          className={FIELD}
          autoFocus
          aria-label={t("products.page.variants.optionName")}
          aria-invalid={lacksTitle || undefined}
          placeholder={t("products.page.variants.optionPlaceholder")}
          value={option.title}
          onChange={(e) =>
            card.change(titleOption(draft, option.id, e.target.value))
          }
          onKeyDown={(e) => {
            if (e.key !== "Enter") return
            e.preventDefault()
            focusField()
          }}
        />
      ) : (
        <Text
          size="small"
          weight="plus"
          className="truncate md:leading-[30px]"
          title={option.title}
        >
          {option.title}
        </Text>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {option.values.map((value) => (
          <ValueChip
            key={value.id ?? `new ${value.text}`}
            card={card}
            option={option}
            value={value}
          />
        ))}
        {isOpen ? (
          <>
            <ValueField
              card={card}
              option={option}
              label={add}
              isInvalid={lacksValues}
            />
            {nextValues(option).map((value) => (
              <button
                key={value}
                type="button"
                data-next-value
                // The field keeps the focus, and stays open.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  focusField()
                  card.add(option.id, value)
                }}
                onBlur={(e) => {
                  if (!row.current?.contains(e.relatedTarget)) {
                    card.setAdding(null)
                  }
                }}
                className="txt-compact-small bg-ui-bg-component text-ui-fg-subtle hover:text-ui-fg-interactive h-10 rounded-md px-2.5 md:h-[30px]"
              >
                {value}
              </button>
            ))}
          </>
        ) : (
          <button
            type="button"
            aria-label={add}
            onClick={() => card.setAdding(option.id)}
            className="border-ui-border-strong bg-ui-bg-base text-ui-fg-interactive hover:border-ui-border-interactive inline-flex size-11 items-center justify-center rounded-md border border-dashed md:size-[30px]"
          >
            <PlusMini />
          </button>
        )}
        {option.isNew && (
          <IconButton
            type="button"
            size="small"
            variant="transparent"
            className="size-11 md:size-7"
            aria-label={t("products.page.variants.removeOption")}
            onClick={() => card.change(dropOption(draft, option.id))}
          >
            <XMark />
          </IconButton>
        )}
      </div>
      {error && (
        <Text
          size="small"
          role="alert"
          className="text-ui-fg-error md:col-start-2"
        >
          {error}
        </Text>
      )}
    </div>
  )
}

/** One value: a new one can be taken back, a saved one is changed with the pencil on. */
const ValueChip = ({
  card,
  option,
  value,
}: {
  card: VariantCard
  option: DraftOption
  value: DraftValue
}) => {
  const { t } = useTranslation()
  const [isRenaming, setIsRenaming] = useState(false)
  const isNew = !value.id
  const swatch = isColourOption(option.title) && (
    <Swatch colours={[value.text]} />
  )

  /** Null when another value has the name. */
  const named = (draft: VariantDraft, name: string): VariantDraft | null => {
    if (!name || name === value.text) return draft
    const next = renameValue(draft, option.id, value.text, name)
    if (next !== draft) return next
    toast.error(t("products.page.variants.valueTaken", { value: name }))
    return null
  }

  if (isRenaming) {
    return (
      <RenameField
        card={card}
        text={value.text}
        label={t("products.page.variants.valueName", { value: value.text })}
        named={named}
        onDone={(name) => {
          setIsRenaming(false)
          const next = name === null ? null : named(card.draft, name)
          if (next && next !== card.draft) card.change(next)
        }}
      />
    )
  }
  if (!isNew && !card.isEditing) {
    return (
      <span
        className={clx(
          CHIP,
          "border-ui-border-base bg-ui-bg-base text-ui-fg-base"
        )}
      >
        {swatch}
        {value.text}
      </span>
    )
  }

  return (
    <span
      className={clx(
        CHIP,
        "pe-0.5",
        isNew
          ? "txt-compact-small-plus dark:bg-ui-bg-component dark:text-ui-fg-interactive border-[#a9b8f4] bg-[#eef1fd] text-[#2f48b0]"
          : "border-ui-border-base bg-ui-bg-base text-ui-fg-base"
      )}
    >
      {swatch}
      {isNew ? (
        value.text
      ) : (
        <button
          type="button"
          aria-label={t("products.page.variants.renameValue", {
            value: value.text,
          })}
          onClick={() => setIsRenaming(true)}
          className="h-full"
        >
          {value.text}
        </button>
      )}
      {/* The last value of an option takes every variant with it. */}
      {isNew || option.values.length > 1 ? (
        <button
          type="button"
          aria-label={t(
            isNew
              ? "products.page.variants.removeValue"
              : "products.page.variants.eraseValue",
            { value: value.text }
          )}
          onClick={() => void card.drop(option.id, value.text)}
          className="hover:bg-ui-bg-base-hover grid size-[34px] place-items-center rounded md:size-6"
        >
          <XMarkMini />
        </button>
      ) : (
        <span aria-hidden className="w-1.5" />
      )}
    </span>
  )
}

const RenameField = ({
  card,
  text,
  label,
  named,
  onDone,
}: {
  card: VariantCard
  text: string
  label: string
  /** The draft with this name; null when it can't have it. */
  named: (draft: VariantDraft, name: string) => VariantDraft | null
  /** Null leaves the name as it was. */
  onDone: (name: string | null) => void
}) => {
  const [typed, setTyped] = useState(text)
  // Enter and Escape take the field away, which also leaves it.
  const isDone = useRef(false)
  const done = (name: string | null) => {
    if (isDone.current) return
    isDone.current = true
    onDone(name)
  }
  const latest = useRef({ named, done })
  latest.current = { named, done }
  useTyping(
    card,
    useMemo(
      () => ({
        take: (draft) => latest.current.named(draft, typed.trim()),
        taken: () => latest.current.done(null),
      }),
      [typed]
    )
  )

  return (
    <input
      className={clx(
        FIELD,
        "border-ui-border-interactive w-[150px] md:w-[130px]"
      )}
      autoFocus
      aria-label={label}
      value={typed}
      onChange={(e) => setTyped(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={(e) => done(e.target.value.trim())}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault()
          done(e.currentTarget.value.trim())
        }
        if (e.key === "Escape") done(null)
      }}
    />
  )
}

/** Where values are typed one after the other, or pasted as a list. */
const ValueField = ({
  card,
  option,
  label,
  isInvalid,
}: {
  card: VariantCard
  option: DraftOption
  label: string
  isInvalid: boolean
}) => {
  const { t } = useTranslation()
  const [text, setText] = useState("")
  const isLeaving = useRef(false)
  const give = (values: string, rest = "") => {
    // The first value of a new option keeps the field open for the next one.
    card.setAdding(option.id)
    if (values.trim()) card.add(option.id, values)
    setText(rest)
  }
  const { setFull } = card
  useTyping(
    card,
    useMemo(
      () =>
        text.trim()
          ? {
              take: (draft, facts) => {
                const next = addValues(draft, facts, option.id, text)
                if (!next) setFull(option.id)
                return next
              },
              taken: () => setText(""),
            }
          : null,
      [text, option.id, setFull]
    )
  )
  const props: ComponentPropsWithoutRef<"input"> = {
    onFocus: () => {
      isLeaving.current = false
    },
    onChange: (e) => {
      isLeaving.current = false
      const { done, rest } = typedValues(e.target.value)
      if (done) give(done, rest)
      else setText(rest)
    },
    onPaste: (e: ClipboardEvent<HTMLInputElement>) => {
      const pasted = e.clipboardData.getData("text")
      if (splitValues(pasted).length < 2) return
      e.preventDefault()
      const { selectionStart, selectionEnd } = e.currentTarget
      const kept =
        text.slice(0, selectionStart ?? text.length) +
        text.slice(selectionEnd ?? text.length)
      give([kept, pasted].filter((one) => one.trim()).join(";"))
    },
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault()
        give(text)
      }
      if (e.key === "Escape") {
        isLeaving.current = true
        setText("")
        card.setAdding(null)
      }
    },
    onBlur: (e) => {
      if (isLeaving.current) return
      if (text.trim()) card.add(option.id, text)
      setText("")
      // The values it suggests are part of it.
      if (!e.relatedTarget?.matches("[data-next-value]")) card.setAdding(null)
    },
  }

  return (
    <input
      {...props}
      data-value-field
      // A new option's name is typed first.
      autoFocus={!option.isNew || card.adding === option.id}
      className={clx(
        FIELD,
        "border-ui-border-interactive w-[150px] md:w-[130px]"
      )}
      enterKeyHint="enter"
      aria-label={label}
      aria-invalid={isInvalid || undefined}
      placeholder={
        option.values.length ? t("products.page.variants.addAnother") : label
      }
      value={text}
    />
  )
}
