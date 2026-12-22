import { Button, Heading, Hint, Text, toast } from "@medusajs/ui"
import { RouteDrawer, useRouteModal } from "../../../components/modals"
import { useTranslation } from "react-i18next"
import { useMemo, useState } from "react"
import { useConfirmImportProducts, useImportProducts } from "../../../hooks/api"
import { UploadImport } from "./components/upload-import"
import { ImportSummary } from "./components/import-summary"
import { Trash } from "@medusajs/icons"
import { FilePreview } from "../../../components/common/file-preview"
import { getProductImportCsvTemplate } from "./helpers/import-template"
import { productsQueryKeys } from "../../../hooks/api/products"
import { queryClient } from "../../../lib/query-client"
import { registeredProductImport } from "../../../lib/product-import"

export const ProductImport = () => {
  const { t } = useTranslation()
  const Registered = registeredProductImport()

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>{t("products.import.header")}</Heading>
        </RouteDrawer.Title>
        <RouteDrawer.Description className="sr-only">
          {t("products.import.description")}
        </RouteDrawer.Description>
      </RouteDrawer.Header>
      {Registered ? (
        <RegisteredImportContent Import={Registered} />
      ) : (
        <ProductImportContent />
      )}
    </RouteDrawer>
  )
}

/** Pagly: the import @pagly/storefront registers, with the drawer's close and the product list's refresh. */
const RegisteredImportContent = ({
  Import,
}: {
  Import: NonNullable<ReturnType<typeof registeredProductImport>>
}) => {
  const { handleSuccess } = useRouteModal()

  return (
    <Import
      onClose={() => handleSuccess()}
      onProductsChanged={() =>
        queryClient.invalidateQueries({ queryKey: productsQueryKeys.lists() })
      }
    />
  )
}

const ProductImportContent = () => {
  const { t } = useTranslation()
  const [filename, setFilename] = useState<string>()
  // Pagly: Importar pressed without a file; uploading one clears it.
  const [missing, setMissing] = useState(false)

  const { mutateAsync: importProducts, isPending, data } = useImportProducts()
  const { mutateAsync: confirm } = useConfirmImportProducts()
  const { handleSuccess } = useRouteModal()

  const productImportTemplateContent = useMemo(() => {
    return getProductImportCsvTemplate()
  }, [])

  const handleUploaded = async (file: File) => {
    setMissing(false)
    setFilename(file.name)
    await importProducts(
      { file },
      {
        onError: (err) => {
          toast.error(err.message)
          setFilename(undefined)
        },
      }
    )
  }

  const handleConfirm = async () => {
    if (!data?.transaction_id || !filename) {
      setMissing(true)
      return
    }

    await confirm(data.transaction_id, {
      onSuccess: () => {
        toast.info(t("products.import.success.title"), {
          description: t("products.import.success.description"),
        })
        handleSuccess()
      },
      onError: (err) => {
        toast.error(err.message)
      },
    })
  }

  const uploadedFileActions = [
    {
      actions: [
        {
          label: t("actions.delete"),
          icon: <Trash />,
          onClick: () => setFilename(undefined),
        },
      ],
    },
  ]

  return (
    <>
      <RouteDrawer.Body>
        <Heading level="h2">{t("products.import.upload.title")}</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          {t("products.import.upload.description")}
        </Text>

        <div className="mt-4">
          {filename ? (
            <FilePreview
              filename={filename}
              loading={isPending}
              activity={t("products.import.upload.preprocessing")}
              actions={uploadedFileActions}
            />
          ) : (
            <UploadImport onUploaded={handleUploaded} />
          )}
        </div>
        {missing && !filename && (
          <Hint className="mt-2" variant="error" role="alert">
            {t("products.import.upload.fileRequired")}
          </Hint>
        )}

        {data?.summary && !!filename && (
          <div className="mt-4">
            <ImportSummary summary={data?.summary} />
          </div>
        )}

        <Heading className="mt-6" level="h2">
          {t("products.import.template.title")}
        </Heading>
        <Text size="small" className="text-ui-fg-subtle">
          {t("products.import.template.description")}
        </Text>
        <div className="mt-4">
          <FilePreview
            filename={"product-import-template.csv"}
            url={productImportTemplateContent}
          />
        </div>
      </RouteDrawer.Body>
      <RouteDrawer.Footer>
        <div className="flex items-center gap-x-2">
          <RouteDrawer.Close asChild>
            <Button size="small" variant="secondary">
              {t("actions.cancel")}
            </Button>
          </RouteDrawer.Close>
          <Button
            onClick={handleConfirm}
            size="small"
            // The file is still being read.
            disabled={isPending}
          >
            {t("actions.import")}
          </Button>
        </div>
      </RouteDrawer.Footer>
    </>
  )
}
