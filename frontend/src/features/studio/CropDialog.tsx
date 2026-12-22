import { useEffect, useId, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/Dialog'

import { CROP_ASPECTS, CROP_SHAPES, MAX_ZOOM, aspectRatio, cropRect, drawCrop, exportCrop, pan, type CropAspect, type CropShape, type CropState } from './cropLogic'
import { MAX_BYTES } from './mediaLogic'
import { btnPrimary, btnSecondary, errorCls, helpCls, labelCls } from './ui'

interface CropDialogProps {
  /** Kırpılacak görselin aynı origin URL'si (tuval kirlenmesin diye yalnız `safeAssetUrl` sonucu). */
  src: string
  name: string
  busy: boolean
  error: string | null
  onCancel: () => void
  onDone: (file: File) => void
}

const PREVIEW_W = 480
const KEY_STEP = 0.05

/** Kırp ve şekil seç: önizleme tuvali çıktının aynısıdır; sürükle ya da ok tuşlarıyla kaydır, kaydırıcıyla yakınlaştır. */
export function CropDialog({ src, name, busy, error, onCancel, onDone }: CropDialogProps): JSX.Element {
  const { t } = useTranslation('studio')
  const uid = useId()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [shape, setShape] = useState<CropShape>('circle')
  const [aspect, setAspect] = useState<CropAspect>('1:1')
  const [crop, setCrop] = useState<CropState>({ zoom: 1, cx: 0.5, cy: 0.5 })
  const [exportFailed, setExportFailed] = useState(false)
  const ratio = aspectRatio(shape, aspect)

  useEffect(() => {
    const el = new Image()
    el.onload = () => {
      setImg(el)
    }
    el.onerror = () => {
      setLoadFailed(true)
    }
    el.src = src
  }, [src])

  const rect = img === null ? null : cropRect(img.naturalWidth, img.naturalHeight, ratio, crop)

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d')
    if (img === null || rect === null || ctx == null) return
    drawCrop(ctx, img, rect, shape, PREVIEW_W, Math.round(PREVIEW_W / ratio))
  })

  const move = (dx: number, dy: number): void => {
    if (img === null) return
    setCrop((c) => pan(img.naturalWidth, img.naturalHeight, ratio, c, dx, dy))
  }

  const save = async (): Promise<void> => {
    if (img === null || rect === null) return
    setExportFailed(false)
    const file = await exportCrop(img, rect, shape, name, MAX_BYTES.image)
    if (file === null) setExportFailed(true)
    else onDone(file)
  }

  const shownError = exportFailed ? t('crop.export_failed') : error

  return (
    <Dialog title={t('crop.title')} onClose={onCancel} className="max-w-2xl">
      {loadFailed ? (
        <p role="alert" className={errorCls}>
          {t('media.no_preview')}
        </p>
      ) : (
        <canvas
          ref={canvasRef}
          width={PREVIEW_W}
          height={Math.round(PREVIEW_W / ratio)}
          tabIndex={0}
          role="img"
          aria-label={t('crop.canvas', { name })}
          aria-describedby={`${uid}-help`}
          className="w-full bg-paper-2 max-w-120 cursor-move touch-none self-center rounded-1 border-(length:--bw-2) border-edge"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { x: e.clientX, y: e.clientY }
          }}
          onPointerMove={(e) => {
            if (drag.current === null || rect === null) return
            // Görseli imleçle taşı: kırpma alanı ters yöne kayar.
            const k = rect.w / e.currentTarget.clientWidth
            move(-(e.clientX - drag.current.x) * k, -(e.clientY - drag.current.y) * k)
            drag.current = { x: e.clientX, y: e.clientY }
          }}
          onPointerUp={() => {
            drag.current = null
          }}
          onKeyDown={(e) => {
            if (rect === null) return
            const step = rect.w * KEY_STEP
            const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
            if (d === undefined) return
            e.preventDefault()
            move(d[0] ?? 0, d[1] ?? 0)
          }}
        />
      )}
      <p id={`${uid}-help`} className={helpCls}>
        {t('crop.help')}
      </p>
      <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
        <legend className={labelCls}>{t('crop.shape')}</legend>
        {CROP_SHAPES.map((s) => (
          <label key={s} className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="radio"
              name={`${uid}-shape`}
              checked={shape === s}
              onChange={() => {
                setShape(s)
              }}
            />
            {t(`crop.shape_${s}`)}
          </label>
        ))}
      </fieldset>
      <fieldset className="flex flex-wrap gap-x-4 gap-y-2" disabled={shape === 'circle'}>
        <legend className={labelCls}>{t('crop.aspect')}</legend>
        {CROP_ASPECTS.map((a) => (
          <label key={a} className="flex min-h-11 items-center gap-2 font-mono text-sm">
            <input
              type="radio"
              name={`${uid}-aspect`}
              checked={ratio === aspectRatio('square', a)}
              onChange={() => {
                setAspect(a)
              }}
            />
            {a}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${uid}-zoom`} className={labelCls}>
          {t('crop.zoom')}
        </label>
        <input
          id={`${uid}-zoom`}
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.05}
          value={crop.zoom}
          className="min-h-11 accent-accent"
          onChange={(e) => {
            setCrop((c) => ({ ...c, zoom: Number(e.target.value) }))
          }}
        />
      </div>
      <div aria-live="assertive">
        {shownError !== null && (
          <p role="alert" className={errorCls}>
            {shownError}
          </p>
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={btnSecondary} onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className={btnPrimary}
          disabled={img === null || busy}
          onClick={() => {
            void save()
          }}
        >
          {busy ? t('media.uploading') : t('crop.save')}
        </button>
      </div>
    </Dialog>
  )
}
