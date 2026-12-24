import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { MediaAsset, MediaKind } from '@/api/types'
import { Icon } from '@/components/Icon'
import { safeAssetUrl } from '@/lib/theme'

import { AudioPlayer } from './AudioPlayer'
import { CropDialog } from './CropDialog'
import { errorText, studioText } from './errorText'
import { ACCEPT, MAX_LABEL, checkUpload, formatBytes } from './mediaLogic'
import { assetName, useMediaPages } from './mediaHooks'
import { studioKeys, uploadMedia } from './studioApi'
import { useToast } from './toastContext'
import { TrimBar, type Trim } from './TrimBar'
import { btnPrimary, btnSecondary, errorCls, helpCls, inputCls, labelCls } from './ui'

/** Küçük önizleme: görsel `<img>`, ses `AudioPlayer`. URL yalnız `safeAssetUrl` allowlist'inden geçerse kullanılır. */
export function MediaPreview({ asset, trim }: { asset: MediaAsset; trim?: Trim | undefined }): JSX.Element {
  const { t } = useTranslation('studio')
  const url = safeAssetUrl(asset.url)
  if (url === null) return <span className={helpCls}>{t('media.no_preview')}</span>
  if (asset.kind === 'image') {
    return <img src={url} alt="" loading="lazy" className="size-16 shrink-0 rounded-1 border-(length:--bw-1) border-line bg-paper object-contain" />
  }
  if (asset.kind === 'audio') return <AudioPlayer url={url} label={assetName(asset)} trim={trim} />
  return (
    <span className="grid size-16 shrink-0 place-items-center rounded-1 border-(length:--bw-1) border-line font-mono text-lg font-bold" aria-hidden="true">
      Aa
    </span>
  )
}

interface UploaderProps {
  /** Verilirse yalnız bu tür kabul edilir (seçici); yoksa kütüphane yüklemesi. */
  only?: MediaKind
  onUploaded?: (asset: MediaAsset) => void
}

/** Dosya seç/sürükle-bırak + isteğe bağlı etiket. İstemci ön kontrolü tür/boyut içindir; sunucu bayt imzasını doğrular. */
export function MediaUploader({ only, onUploaded }: UploaderProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const qc = useQueryClient()
  const notify = useToast()
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [label, setLabel] = useState('')
  const [clientCode, setClientCode] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const submitting = useRef(false)

  const upload = useMutation({
    mutationFn: ({ f, l }: { f: File; l: string }) => uploadMedia(f, l),
    onSuccess: async (asset) => {
      notify(t('media.uploaded'))
      setFile(null)
      setLabel('')
      if (inputRef.current) inputRef.current.value = ''
      await qc.invalidateQueries({ queryKey: studioKeys.media() })
      onUploaded?.(asset)
    },
    onSettled: () => {
      submitting.current = false
    },
  })

  const choose = (f: File | undefined): void => {
    upload.reset()
    if (f === undefined) {
      setFile(null)
      setClientCode(null)
      return
    }
    const res = checkUpload(f, only)
    if (!res.ok) {
      setFile(null)
      setClientCode(res.code)
      if (inputRef.current) inputRef.current.value = ''
      return
    }
    setClientCode(null)
    setFile(f)
  }

  const send = (): void => {
    if (file === null || submitting.current) return
    submitting.current = true
    upload.mutate({ f: file, l: label })
  }

  const errorMsg =
    clientCode !== null ? errorText(i18n, clientCode) : upload.isError ? errorText(i18n, isApiError(upload.error) ? upload.error.code : 'unknown') : null
  const limits = studioText(i18n, only === undefined ? 'media.limits' : `media.limits_${only}`)

  return (
    <div className="flex flex-col gap-3">
      <div
        className={`flex flex-col gap-2 rounded-1 border-(length:--bw-1) border-dashed p-4 ${dragging ? 'border-accent bg-paper' : 'border-line'}`}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => {
          setDragging(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          choose(e.dataTransfer.files[0])
        }}
      >
        {/* Tarayıcının kendi düğmesi cihazın dilindedir; görünen düğme etikettir. */}
        <input
          ref={inputRef}
          id={`${uid}-file`}
          type="file"
          accept={ACCEPT[only ?? '']}
          disabled={upload.isPending}
          aria-describedby={`${uid}-limits`}
          className="peer sr-only"
          onChange={(e) => {
            choose(e.target.files?.[0])
          }}
        />
        <label
          htmlFor={`${uid}-file`}
          className={`${btnSecondary} w-fit cursor-pointer peer-focus-visible:[outline:var(--bw-2)_solid_var(--c-focus)] peer-focus-visible:outline-offset-3 peer-disabled:opacity-50`}
        >
          <Icon name="file-import" className="size-4.5" />
          {t('media.choose_file')}
        </label>
        <p id={`${uid}-limits`} className={helpCls}>
          {t('media.drop_hint')} {limits}
        </p>
      </div>
      {file !== null && (
        <div className="flex flex-wrap items-end gap-3">
          <p className="text-sm">
            <span className="font-semibold">{file.name}</span> <span className="text-ink-muted">({formatBytes(file.size)})</span>
          </p>
          <div className="flex min-w-48 flex-1 flex-col gap-1">
            <label htmlFor={`${uid}-label`} className={labelCls}>
              {t('media.label')}
            </label>
            <input
              id={`${uid}-label`}
              type="text"
              maxLength={MAX_LABEL}
              value={label}
              className={inputCls}
              disabled={upload.isPending}
              onChange={(e) => {
                setLabel(e.target.value)
              }}
              onKeyDown={(e) => {
                // Üst form varsa Enter formu göndermesin; yalnız yüklemeyi başlatır.
                if (e.key === 'Enter') {
                  e.preventDefault()
                  send()
                }
              }}
            />
          </div>
          <button type="button" className={btnPrimary} disabled={upload.isPending} onClick={send}>
            {upload.isPending ? t('media.uploading') : t('media.upload')}
          </button>
        </div>
      )}
      <div aria-live="assertive">
        {errorMsg !== null && (
          <p role="alert" className={errorCls}>
            {errorMsg}
          </p>
        )}
      </div>
      <div role="status" aria-live="polite" className="sr-only">
        {upload.isPending ? t('media.uploading') : ''}
      </div>
    </div>
  )
}

/** Kesme satırının altındaki ikincil işler. */
const QUIET = 'min-h-9.5 rounded-pill px-3 text-sm font-semibold text-ink hover:bg-hover'

interface PickerProps {
  kind: MediaKind
  value: string | null
  /** Seçimde `asset` bilinir (kaldırmada yok); çağıran önizleme için URL'yi saklayabilir. */
  onChange: (id: string | null, asset?: MediaAsset) => void
  /** Alanın görünen adı (grup etiketi). */
  label: string
  /** Kaldır düğmesi metni (varsayılan: "Kaldır"). */
  removeLabel?: string
  /** Seçili dosya kütüphanede yoksa (sistem ses paketi) önizleme adresi. */
  fallbackUrl?: string | undefined
  /** Ses seçicide: seçili ses kesme satırıyla, ad ve düğmeler tek satırda gösterilir. */
  trim?: Trim
}

/** Kütüphaneden seç ya da yükle; seçili dosya önizlenir, kaldırılabilir. Tema yuvaları ve soru medyası için ortak. */
export function MediaPicker({ kind, value, onChange, label, removeLabel, fallbackUrl, trim }: PickerProps): JSX.Element {
  const { t } = useTranslation('studio')
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const restore = useRef(false)
  const { i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const [dragging, setDragging] = useState(false)
  const [dropCode, setDropCode] = useState<string | null>(null)
  const pages = useMediaPages(kind)
  const items = pages.data?.pages.flatMap((p) => p.items) ?? []
  // Alana bırakılan dosya etiketsiz yüklenir ve hemen seçilir (prototip: sürükle-bırak).
  const drop = useMutation({
    mutationFn: (f: File) => uploadMedia(f, ''),
    onSuccess: async (asset) => {
      await qc.invalidateQueries({ queryKey: studioKeys.media() })
      onChange(asset.id, asset)
    },
    onError: (err) => {
      setDropCode(isApiError(err) ? err.code : 'unknown')
    },
  })
  // Kırpma yeni bir varlık yükler (orijinal kütüphanede kalır; S41) ve onu seçer.
  const [cropping, setCropping] = useState(false)
  const cropUpload = useMutation({
    mutationFn: ({ f, l }: { f: File; l: string }) => uploadMedia(f, l),
    onSuccess: async (asset) => {
      await qc.invalidateQueries({ queryKey: studioKeys.media() })
      setCropping(false)
      onChange(asset.id, asset)
    },
  })
  const dropFile = (f: File | undefined): void => {
    if (f === undefined || drop.isPending) return
    const res = checkUpload(f, kind)
    setDropCode(res.ok ? null : res.code)
    if (res.ok) drop.mutate(f)
  }
  const selected = value === null ? undefined : items.find((a) => a.id === value)
  const selectedUrl = selected?.kind === 'image' ? safeAssetUrl(selected.url) : null

  useEffect(() => {
    if (!open && restore.current) {
      restore.current = false
      triggerRef.current?.focus()
    }
  }, [open])

  const compact = trim !== undefined && value !== null

  const close = (): void => {
    restore.current = true
    setOpen(false)
  }
  const pick = (a: MediaAsset): void => {
    onChange(a.id, a)
    close()
  }

  return (
    <div
      role="group"
      aria-label={label}
      className={`flex flex-col gap-2 rounded-2 border-(length:--bw-2) p-3 ${value === null ? 'border-dashed' : ''} ${dragging ? 'border-accent bg-paper-2' : 'border-edge bg-paper'}`}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => {
        setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        dropFile(e.dataTransfer.files[0])
      }}
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.stopPropagation()
          close()
        }
      }}
    >
      {!compact && <p className="text-sm font-semibold">{label}</p>}
      {drop.isPending ? (
        <p role="status">{t('media.uploading')}</p>
      ) : value === null ? (
        <p className={helpCls}>{t('media.drop_hint')}</p>
      ) : selected !== undefined ? (
        <div className="flex flex-wrap items-center gap-3">
          <MediaPreview asset={selected} trim={trim} />
          {!compact && <span className="text-sm">{assetName(selected)}</span>}
        </div>
      ) : kind === 'audio' && fallbackUrl !== undefined && fallbackUrl !== '' ? (
        <div className="flex flex-wrap items-center gap-3">
          <AudioPlayer url={fallbackUrl} label={label} />
          <span className="text-sm">{t('media.system_asset')}</span>
        </div>
      ) : (
        <>
          <p className={helpCls}>{pages.isPending ? t('status.loading') : t('media.selected_unknown')}</p>
          {trim !== undefined && <TrimBar trim={trim} duration={0} time={0} onSeek={() => undefined} />}
        </>
      )}
      <div className={`flex flex-wrap items-center ${compact ? 'gap-1' : 'gap-2'}`}>
        {compact && <span className="mr-auto min-w-0 truncate text-sm text-ink-muted">{selected === undefined ? '' : assetName(selected)}</span>}
        <button
          ref={triggerRef}
          type="button"
          className={compact ? QUIET : btnSecondary}
          aria-expanded={open}
          aria-label={`${value === null ? t('media.choose') : t('media.change')}: ${label}`}
          onClick={() => {
            setOpen((o) => !o)
          }}
        >
          {value === null ? t('media.choose') : t('media.change')}
        </button>
        {selected !== undefined && selectedUrl !== null && (
          <button
            type="button"
            className={btnSecondary}
            aria-label={`${t('crop.open')}: ${label}`}
            onClick={() => {
              cropUpload.reset()
              setCropping(true)
            }}
          >
            {t('crop.open')}
          </button>
        )}
        {value !== null && (
          <button
            type="button"
            className={compact ? QUIET : btnSecondary}
            aria-label={`${removeLabel ?? t('media.remove')}: ${label}`}
            onClick={() => {
              onChange(null)
            }}
          >
            {removeLabel ?? t('media.remove')}
          </button>
        )}
      </div>
      {dropCode !== null && (
        <p role="alert" className={errorCls}>
          {errorText(i18n, dropCode)}
        </p>
      )}
      {cropping && selected !== undefined && selectedUrl !== null && (
        <CropDialog
          src={selectedUrl}
          name={selected.original_name}
          busy={cropUpload.isPending}
          error={cropUpload.isError ? errorText(i18n, isApiError(cropUpload.error) ? cropUpload.error.code : 'unknown') : null}
          onCancel={() => {
            setCropping(false)
          }}
          onDone={(f) => {
            cropUpload.mutate({ f, l: t('crop.label', { name: assetName(selected) }).slice(0, MAX_LABEL) })
          }}
        />
      )}
      {open && (
        <div className="flex flex-col gap-3 rounded-1 border-(length:--bw-1) border-line bg-paper p-3">
          <p className="text-sm font-semibold">{t('media.library')}</p>
          {pages.isPending && <p role="status">{t('status.loading')}</p>}
          {pages.isError && (
            <p role="alert" className={errorCls}>
              {t('media.load_failed')}
            </p>
          )}
          {pages.isSuccess && items.length === 0 && <p className={helpCls}>{t('media.empty_kind')}</p>}
          <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto">
            {items.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3">
                <MediaPreview asset={a} />
                <span className="min-w-0 flex-1 truncate text-sm">{assetName(a)}</span>
                <button
                  type="button"
                  className={btnSecondary}
                  aria-label={t('media.pick_named', { name: assetName(a) })}
                  aria-current={a.id === value ? 'true' : undefined}
                  onClick={() => {
                    pick(a)
                  }}
                >
                  {t('media.pick')}
                </button>
              </li>
            ))}
          </ul>
          {pages.hasNextPage && (
            <div>
              <button
                type="button"
                className={btnSecondary}
                disabled={pages.isFetchingNextPage}
                onClick={() => {
                  void pages.fetchNextPage()
                }}
              >
                {t('media.more')}
              </button>
            </div>
          )}
          <MediaUploader
            only={kind}
            onUploaded={pick}
          />
          <div>
            <button type="button" className={btnSecondary} onClick={close}>
              {t('media.close')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
