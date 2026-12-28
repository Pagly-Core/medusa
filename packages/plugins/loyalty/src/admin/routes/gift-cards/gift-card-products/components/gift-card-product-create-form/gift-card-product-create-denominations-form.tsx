// Pagly: numbers here go through the ui package's one reader (`readNumber`).
import {
  createDataGridHelper,
  createDataGridPriceColumns,
  DataGrid,
} from "@medusajs/dashboard/components";
import { HttpTypes } from "@medusajs/types";
import i18next from "i18next";
import { useMemo } from "react";
import { UseFormReturn, useWatch } from "react-hook-form";
import { useRouteModal } from "../../../../../components/modals";
import { ProductCreateVariantSchema } from "./schema";
import { ProductCreateSchemaType } from "./types";

type GiftCardProductCreateDenominationsFormProps = {
  form: UseFormReturn<ProductCreateSchemaType>;
  regions: HttpTypes.AdminRegion[];
  store: HttpTypes.AdminStore;
  pricePreferences: HttpTypes.AdminPricePreference[];
};

export const GiftCardProductCreateDenominationsForm = ({
  form,
  regions,
  store,
  pricePreferences,
}: GiftCardProductCreateDenominationsFormProps) => {
  const { setCloseOnEscape } = useRouteModal();

  const currencyCodes = useMemo(
    () => store?.supported_currencies?.map((c) => c.currency_code) || [],
    [store]
  );

  const denominations = useWatch({
    control: form.control,
    name: "denominations",
    defaultValue: [],
  });

  const columns = useColumns({
    denominations,
    currencies: currencyCodes,
    regions,
    pricePreferences,
  });

  const variantData = useMemo(() => {
    const ret: any[] = [];

    denominations.forEach((v, i) => {
      ret.push({ ...v, originalIndex: i });
    });

    return ret;
  }, [denominations]);

  return (
    <div className="flex size-full flex-col divide-y overflow-hidden">
      <DataGrid
        columns={columns}
        data={variantData}
        state={form}
        onEditingChange={(editing) => setCloseOnEscape(!editing)}
      />
    </div>
  );
};

const columnHelper = createDataGridHelper<
  ProductCreateVariantSchema,
  ProductCreateSchemaType
>();

const useColumns = ({
  denominations = [],
  currencies = [],
  regions = [],
  pricePreferences = [],
}: {
  denominations: { value: string }[];
  currencies?: string[];
  regions?: HttpTypes.AdminRegion[];
  pricePreferences?: HttpTypes.AdminPricePreference[];
}) => {
  return useMemo(
    () => [
      columnHelper.column({
        id: "denominations",
        header: () => (
          <div className="flex size-full items-center overflow-hidden">
            <span className="truncate">Denomination</span>
          </div>
        ),
        cell: (context: any) => {
          return (
            <DataGrid.ReadonlyCell context={context}>
              {context.row.original.value}
            </DataGrid.ReadonlyCell>
          );
        },
        disableHiding: true,
      }),

      ...createDataGridPriceColumns<
        ProductCreateVariantSchema,
        ProductCreateSchemaType
      >({
        currencies,
        regions,
        pricePreferences,
        t: i18next.t,
        getFieldName: (context, value) => {
          return `denominations.${context.row.original.originalIndex}.prices.${value}`;
        },
      }),
    ],
    [currencies, regions, denominations, pricePreferences]
  );
};
