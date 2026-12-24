import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type JSX, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { MediaAsset, MediaKind } from '@/api/types'
import { Icon } from '@/components/Icon'
import { safeAssetUrl } from '@/lib/theme'

import { openTab, useContextMenu } from './menuContext'
import { errorText, studioText } from './errorText'
import { MAX_LABEL, MEDIA_KINDS, formatBytes } from './mediaLogic'
import { assetName, mediaErrorText, useMediaPages } from './mediaHooks'
import { AudioPlayer } from './AudioPlayer'
import { MediaUploader } from './MediaParts'
import { PageTitle } from './PageTitle'
import { deleteMedia, patchMediaLabel, studioKeys } from './studioApi'
import { useToast } from './toastContext'
import { btnIcon, btnPrimary, btnSecondary, errorCls, headingCls, helpCls, inputCls, labelCls, panelCls } from './ui'

/** Rota: /studio/media — kütüphane: liste, yükleme, etiket düzenleme, silme. */
export default function MediaPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const [kind, setKind] = useState<MediaKind | ''>('')
  const pages = useMediaPages(kind)
  const items = pages.data?.pages.flatMap((p) => p.items) ?? []

  return (
    <div className="flex flex-col gap-6">
      <PageTitle>{t('media.title')}</PageTitle>
      <p className={helpCls}>{t('media.intro')}</p>

      <section aria-labelledby={`${uid}-up`} className={`${panelCls} flex max-w-2xl flex-col gap-3`}>
        <h2 id={`${uid}-up`} className={headingCls}>
          {t('media.upload_title')}
        </h2>
        <MediaUploader />
      </section>

      <section aria-labelledby={`${uid}-list`} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id={`${uid}-list`} className={`${headingCls} flex-1`}>
            {t('media.library')}
          </h2>
          <div className="flex items-center gap-2">
            <label htmlFor={`${uid}-kind`} className={labelCls}>
              {t('media.filter')}
            </label>
            <select
              id={`${uid}-kind`}
              className={`${inputCls} w-auto!`}
              value={kind}
              onChange={(e) => {
                setKind(MEDIA_KINDS.find((k) => k === e.target.value) ?? '')
              }}
            >
              <option value="">{t('media.kind_all')}</option>
              {MEDIA_KINDS.map((k) => (
                <option key={k} value={k}>
                  {studioText(i18n, `media.kind_${k}`)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {pages.isPending && (
          <p role="status" className="text-ink-muted">
            {t('status.loading')}
          </p>
        )}
        {pages.isError && (
          <div role="alert" className="flex flex-col items-start gap-3">
            <p className={errorCls}>{errorText(i18n, isApiError(pages.error) ? pages.error.code : 'unknown')}</p>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => {
                void pages.refetch()
              }}
            >
              {t('status.retry')}
            </button>
          </div>
        )}
        {pages.isSuccess && items.length === 0 && <p className={helpCls}>{t('media.empty')}</p>}
        {items.length > 0 && (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3 max-sm:grid-cols-2" aria-label={t('media.library')}>
            {items.map((a) => (
              <MediaCard key={a.id} asset={a} />
            ))}
          </ul>
        )}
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
              {pages.isFetchingNextPage ? t('status.loading') : t('media.more')}
            </button>
          </div>
        )}
      </section>
    </div>
  )
}

function MediaCard({ asset }: { asset: MediaAsset }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const qc = useQueryClient()
  const notify = useToast()
  const openMenu = useContextMenu()
  const [editing, setEditing] = useState(false)
  const [label, setLabel] = useState(asset.label ?? '')
  const labelRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (editing) labelRef.current?.focus()
  }, [editing])

  const save = useMutation({
    mutationFn: () => patchMediaLabel(asset.id, label),
    onSuccess: async () => {
      notify(t('media.label_saved'))
      setEditing(false)
      await qc.invalidateQueries({ queryKey: studioKeys.media() })
    },
  })
  const remove = useMutation({
    mutationFn: () => deleteMedia(asset.id),
    onSuccess: async () => {
      notify(t('media.deleted'))
      await qc.invalidateQueries({ queryKey: studioKeys.media() })
    },
  })

  const name = assetName(asset)
  const error = save.isError ? errorText(i18n, isApiError(save.error) ? save.error.code : 'unknown') : remove.isError ? mediaErrorText(i18n, remove.error) : null

  const url = safeAssetUrl(asset.url)
  const editLabel = (): void => {
    setLabel(asset.label ?? '')
    setEditing(true)
  }

  const kindName = studioText(i18n, `media.kind_${asset.kind}`)
  const menu = (e: MouseEvent): void => {
    openMenu(
      e,
      name,
      [
        { icon: 'edit', label: t('media.edit_label'), disabled: editing, onSelect: editLabel },
        {
          icon: 'external-link',
          label: t('menu.open_file'),
          disabled: url === null,
          onSelect: () => {
            if (url !== null) openTab(url)
          },
        },
        {
          icon: 'trash',
          tone: 'danger',
          group: true,
          label: t('media.delete'),
          disabled: remove.isPending,
          confirm: { message: t('media.delete_confirm', { name }), yes: t('media.delete_yes') },
          onSelect: () => {
            remove.mutate()
          },
        },
      ],
      { detail: `${kindName} · ${t('media.usage', { count: asset.usage_count })}` },
    )
  }

  return (
    <li className={`${panelCls} flex min-w-0 flex-col gap-2 p-2!`} onContextMenu={menu}>
      <div className="grid aspect-video place-items-center overflow-hidden rounded-1 bg-paper-2">
        {asset.kind === 'image' && url !== null ? (
          <img src={url} alt="" loading="lazy" className="size-full object-contain" />
        ) : asset.kind === 'font' ? (
          <span aria-hidden="true" className="text-2xl font-extrabold text-ink-muted">
            Aa
          </span>
        ) : (
          <Icon name={asset.kind === 'audio' ? 'volume' : 'photo'} className="size-7.5 text-ink-muted" />
        )}
      </div>
      {asset.kind === 'audio' && url !== null && <AudioPlayer url={url} label={name} className="min-w-0" />}
      {editing ? (
        <form
          noValidate
          className="flex flex-col gap-2 p-1"
          onSubmit={(e) => {
            e.preventDefault()
            if (!save.isPending) save.mutate()
          }}
        >
          <label htmlFor={`${uid}-label`} className={labelCls}>
            {t('media.label')}
          </label>
          <input
            id={`${uid}-label`}
            type="text"
            maxLength={MAX_LABEL}
            value={label}
            className={inputCls}
            ref={labelRef}
            onChange={(e) => {
              setLabel(e.target.value)
            }}
          />
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={btnPrimary} disabled={save.isPending}>
              {save.isPending ? t('form.saving') : t('detail.save')}
            </button>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => {
                setEditing(false)
                save.reset()
              }}
            >
              {t('common.cancel')}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex items-start gap-1 pl-1">
          <div className="min-w-0 flex-1 pt-1">
            <p className="truncate font-semibold" title={name}>
              {name}
            </p>
            <p className={helpCls}>
              {kindName} · {formatBytes(asset.size_bytes)}
              {asset.width !== undefined && asset.height !== undefined ? ` · ${String(asset.width)}×${String(asset.height)}` : ''} ·{' '}
              {t('media.usage', { count: asset.usage_count })}
            </p>
          </div>
          <button type="button" className={`${btnIcon} shrink-0 border-transparent`} aria-label={t('quizzes.more', { title: name })} aria-haspopup="menu" onClick={menu}>
            <Icon name="dots" />
          </button>
        </div>
      )}
      <div aria-live="assertive">
        {error !== null && (
          <p role="alert" className={`${errorCls} px-1`}>
            {error}
          </p>
        )}
      </div>
    </li>
  )
}
