import { Divider } from "@medusajs/ui"
import { UseFormReturn, useWatch } from "react-hook-form"

import { registeredPromotionCombinations } from "../../../../../lib/promotion-combinations"
import type { CreatePromotionSchemaType } from "./form-schema"

/** Pagly: which discounts it combines with, as the plugin's section asks it. */
export const CombinationsField = ({
  form,
}: {
  form: UseFormReturn<CreatePromotionSchemaType>
}) => {
  const [code, isAutomatic, method, value] = useWatch({
    control: form.control,
    name: ["code", "is_automatic", "application_method", "combines_with"],
  })
  const Combinations = registeredPromotionCombinations()

  if (!Combinations) {
    return null
  }

  const off = parseFloat(String(method?.value ?? ""))
  const isShare = method?.type === "percentage"
  const inRange = off > 0 && (!isShare || off <= 100)

  return (
    <>
      <Divider />
      <Combinations
        kind={
          method?.target_type === "shipping_methods"
            ? "shipping"
            : isAutomatic === "true"
              ? "automatic"
              : "code"
        }
        name={code}
        percentage={isShare && inRange ? off : null}
        amount={!isShare && inRange ? off : null}
        currency_code={method?.currency_code ?? null}
        value={value}
        onChange={(next) =>
          form.setValue("combines_with", next, { shouldDirty: true })
        }
      />
    </>
  )
}
