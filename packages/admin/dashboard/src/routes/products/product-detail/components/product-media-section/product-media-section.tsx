import { ProductMediaPreview } from "../../../common/components/product-media-preview/product-media-preview"
import { isVideoUrl, markMainPhoto } from "../../../common/is-video-url"
import { ExclamationCircle, PencilSquare, Plus } from "@medusajs/icons"
import {
  Button,
  Checkbox,
  CommandBar,
  Container,
  Heading,
  IconButton,
  Text,
  clx,
  toast,
  usePrompt,
} from "@medusajs/ui"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useNavigate } from "react-router-dom"
import { useUpdateProduct } from "../../../../../hooks/api/products"
import { sdk } from "../../../../../lib/client"
import { useMediaAlts } from "../../../../../lib/media-alt"
import { imagesByRank, photosAfterDelete } from "../../../common/images-by-rank"
import { HttpTypes } from "@medusajs/types"

type ProductMedisaSectionProps = {
  product: HttpTypes.AdminProduct
}

export const ProductMediaSection = ({ product }: ProductMedisaSectionProps) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const navigate = useNavigate()

  const [selection, setSelection] = useState<Record<string, boolean>>({})

  const media = getMedia(product)
  // Pagly: each photo's words in the media library; a photo without any is
  // marked so the merchant sees what is left to describe.
  const { enabled: altEnabled, alts } = useMediaAlts(media.map((m) => m.url))

  const handleCheckedChange = (id: string) => {
    setSelection((prev) => {
      if (prev[id]) {
        const { [id]: _, ...rest } = prev
        return rest
      } else {
        return { ...prev, [id]: true }
      }
    })
  }

  const { mutateAsync } = useUpdateProduct(product.id)

  const handleDelete = async () => {
    const ids = Object.keys(selection)
    const includingThumbnail = ids.some(
      (id) => media.find((m) => m.id === id)?.isThumbnail
    )

    const res = await prompt({
      title: t("general.areYouSure"),
      description: includingThumbnail
        ? t("products.media.deleteWarningWithThumbnail", {
            count: ids.length,
          })
        : t("products.media.deleteWarning", {
            count: ids.length,
          }),
      confirmText: t("actions.delete"),
      cancelText: t("actions.cancel"),
    })

    if (!res) {
      return
    }

    // Pagly: the main photo is always the first photo; one kept apart from
    // the photos stays in front unless it is deleted.
    await mutateAsync(
      photosAfterDelete(product.images, product.thumbnail, ids, {
        mainDeleted: ids.includes(OUTSIDE_THUMBNAIL_ID),
      }),
      {
        onSuccess: () => {
          setSelection({})
        },
      }
    )
  }

  // Pagly: photos dropped anywhere on the card are uploaded and added after
  // the rest; the card itself shows it while they are dragged over it.
  const [dragging, setDragging] = useState(false)
  // The browser offers a photo of the page as a file too: one of the card's
  // own, dropped back on it, would be added twice.
  const dragged = useRef<Element | null>(null)
  const isOwn = () => !!dragged.current?.isConnected
  const [uploading, setUploading] = useState(false)
  const addFiles = async (files: File[]) => {
    const pictures = files.filter((f) => /^(image|video)\//.test(f.type))
    // One upload at a time: a second would build on photos the first changes.
    if (!pictures.length || uploading) return
    setUploading(true)
    try {
      const { files: uploaded } = await sdk.admin.upload.create({
        files: pictures,
      })
      const images = [
        ...imagesByRank(product.images ?? []).map((i) => ({
          id: i.id,
          url: i.url,
        })),
        ...uploaded.map((f) => ({ url: f.url })),
      ]
      await mutateAsync({
        images,
        thumbnail: product.thumbnail || images[0]?.url,
      })
    } catch {
      toast.error(t("products.media.failedToUpload"))
    } finally {
      setUploading(false)
    }
  }
  const missingAlt = altEnabled
    ? media.filter((m) => m.url in alts && !alts[m.url]?.trim()).length
    : 0

  return (
    <Container
      className={clx(
        "divide-y p-0",
        dragging &&
          "dark:bg-ui-bg-component bg-[#f5f6fe] outline outline-2 -outline-offset-2 outline-[#acb1f1]"
      )}
      data-dragging={dragging || undefined}
      onDragStart={(e) => {
        dragged.current = e.target as Element
      }}
      onDragEnd={() => {
        dragged.current = null
      }}
      onDragOver={(e) => {
        if (isOwn() || !e.dataTransfer.types.includes("Files")) return
        e.preventDefault()
        setDragging(!uploading)
      }}
      onDragLeave={(e) => {
        // Crossing from one part of the card to another is not leaving it.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragging(false)
        }
      }}
      onDrop={(e) => {
        setDragging(false)
        if (isOwn()) return
        e.preventDefault()
        void addFiles(Array.from(e.dataTransfer.files))
      }}
    >
      {/* Pagly: Fotos, the main photo big and the rest beside it, then a row to add more. */}
      <div className="flex items-center justify-between p-5">
        <Heading level="h2" className="flex items-center gap-x-1.5">
          {t("products.page.photos.title")}
          {media.length > 0 && (
            <>
              <span aria-hidden className="bg-ui-fg-muted size-0.5 rounded-full" />
              <span className="text-ui-fg-muted font-normal tabular-nums">
                {media.length}
              </span>
            </>
          )}
        </Heading>
        <IconButton size="small" variant="transparent" asChild>
          <Link to="media?view=edit" aria-label={t("actions.editImages")}>
            <PencilSquare />
          </Link>
        </IconButton>
      </div>
      {media.length > 0 ? (
        <>
          <div className="grid grid-cols-2 gap-[15px] p-5 sm:grid-cols-4">
            {media.map((i, index) => {
              const isSelected = selection[i.id]
              const main = index === 0

              return (
                <div
                  className={clx(
                    "transition-fg group relative aspect-square size-full cursor-pointer overflow-hidden rounded-[10px] border bg-[#fef9f6]",
                    main
                      ? "col-span-2 row-span-2 border-[#acb1f1]"
                      : "border-[#e4e4e4] hover:border-[#d4d4d4]"
                  )}
                  key={i.id}
                >
                  <div
                    className={clx(
                      "transition-fg invisible absolute right-2.5 top-2.5 z-[1] opacity-0 group-hover:visible group-hover:opacity-100",
                      {
                        "visible opacity-100": isSelected,
                      }
                    )}
                  >
                    <Checkbox
                      checked={selection[i.id] || false}
                      onCheckedChange={() => handleCheckedChange(i.id)}
                    />
                  </div>
                  {i.isThumbnail && (
                    <span className="txt-compact-xsmall-plus pointer-events-none absolute left-2.5 top-2.5 z-[1] rounded border border-[rgba(172,177,241,0.5)] bg-[#fafafa] px-1 leading-[18px] text-[#5371e9]">
                      {t("products.page.photos.main")}
                    </span>
                  )}
                  {/* Pagly: the whole photo, whatever its shape; a tall can in
                      the square tile showed only a strip of its middle. */}
                  <Link
                    to={`media`}
                    state={{ curr: index }}
                    className="block size-full"
                  >
                    {isVideoUrl(i.url) ? (
                      <ProductMediaPreview
                        url={i.url}
                        className="size-full object-contain"
                      />
                    ) : (
                      <img
                        src={i.url}
                        alt={alts[i.url]?.trim() || `${product.title} image`}
                        className="size-full object-contain"
                      />
                    )}
                  </Link>
                  {altEnabled && i.url in alts && !alts[i.url]?.trim() && (
                    <span className="txt-compact-xsmall pointer-events-none absolute bottom-2.5 left-2.5 rounded border border-[#dddddd] bg-[#f4f4f4] px-1 leading-[18px] text-[rgba(48,48,48,0.8)]">
                      {t("products.media.altMissing")}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
          <div className="px-5 py-3">
            <label className="txt-compact-small text-ui-fg-subtle focus-within:shadow-borders-focus inline-flex cursor-pointer items-center gap-x-2.5 rounded">
              <input
                type="file"
                multiple
                accept="image/*,video/*"
                className="sr-only"
                disabled={uploading}
                onChange={(e) => {
                  void addFiles(Array.from(e.target.files ?? []))
                  e.target.value = ""
                }}
              />
              <span className="txt-compact-small-plus flex items-center gap-x-1.5 text-[#5371e9]">
                <Plus />
                {uploading
                  ? t("products.page.photos.uploading")
                  : t("products.page.photos.addMore")}
              </span>
              {!uploading && <span>{t("products.page.photos.orDrop")}</span>}
            </label>
          </div>
        </>
      ) : (
        <div className="flex flex-col items-start gap-3 px-5 py-[15px] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col">
            <Text size="small" leading="compact" weight="plus">
              {t("products.page.photos.empty.title")}
            </Text>
            <Text size="small" className="text-ui-fg-subtle">
              {t("products.page.photos.empty.detail")}
            </Text>
          </div>
          {uploading ? (
            <Button size="small" variant="secondary" disabled>
              {t("products.page.photos.uploading")}
            </Button>
          ) : (
            <Button size="small" variant="secondary" asChild>
              <Link to="media?view=edit">
                {t("products.page.photos.empty.action")}
              </Link>
            </Button>
          )}
        </div>
      )}
      {missingAlt > 0 && (
        <div className="txt-small text-ui-fg-subtle flex items-center gap-x-2 px-5 py-[15px]">
          <ExclamationCircle className="text-ui-fg-muted shrink-0" />
          {t("products.page.photos.altSummary", { count: missingAlt })}
        </div>
      )}
      <CommandBar open={!!Object.keys(selection).length}>
        <CommandBar.Bar>
          <CommandBar.Value>
            {t("general.countSelected", {
              count: Object.keys(selection).length,
            })}
          </CommandBar.Value>
          <CommandBar.Seperator />
          <CommandBar.Command
            action={handleDelete}
            label={t("actions.delete")}
            shortcut="d"
          />
          {Object.keys(selection).length === 1 && (
            <CommandBar.Command
              action={() => {
                navigate(`images/${Object.keys(selection)[0]}/variants`)
                setSelection({})
              }}
              label={t("products.media.manageImageVariants")}
              shortcut="m"
            />
          )}
        </CommandBar.Bar>
      </CommandBar>
    </Container>
  )
}

type Media = {
  id: string
  url: string
  isThumbnail: boolean
}

const OUTSIDE_THUMBNAIL_ID = "img_thumbnail"

const getMedia = (product: HttpTypes.AdminProduct) => {
  const { images = [], thumbnail } = product

  const media: Media[] = imagesByRank(images).map((image) => ({
    id: image.id,
    url: image.url,
    isThumbnail: image.url === thumbnail,
  }))

  if (thumbnail && !media.some((mediaItem) => mediaItem.url === thumbnail)) {
    media.unshift({
      id: OUTSIDE_THUMBNAIL_ID,
      url: thumbnail,
      isThumbnail: true,
    })
  }

  // Pagly: the main photo is always the first photo.
  return markMainPhoto(media)
}
