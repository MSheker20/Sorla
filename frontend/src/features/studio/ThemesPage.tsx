import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { ApiError, isApiError } from '@/api/client'
import type { StudioTheme } from '@/api/types'

import { ConfirmInline } from './ConfirmInline'
import { errorText } from './errorText'
import { mediaErrorText } from './mediaHooks'
import { useContextMenu } from './menuContext'
import { createTheme, deleteTheme, listThemes, studioKeys } from './studioApi'
import { itemValues, type GalleryItem } from './themeCatalog'
import { ThemeEditor } from './ThemeEditor'
import { ThemeGallery } from './ThemeGallery'
import { copyName, themePayload, themeValues, type ThemeFormValues } from './themeLogic'
import { ThemePromo } from './ThemePromo'
import { useToast } from './toastContext'
import { btnDanger, btnPrimary, btnSecondary, errorCls } from './ui'

type Editing = { theme: StudioTheme } | { initial?: ThemeFormValues } | null

/** Rota: /studio/themes — tema galerisi, tanıtım penceresi ve düzenleyici (DESIGN §5.4). */
export default function ThemesPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const openMenu = useContextMenu()
  const query = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes, retry: false })
  const [editing, setEditing] = useState<Editing>(null)
  const [promo, setPromo] = useState<GalleryItem | null>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const themes = query.data ?? []

  const onError = (err: unknown): void => {
    notify(mediaErrorText(i18n, err))
  }
  const remove = useMutation({
    mutationFn: (th: StudioTheme) => deleteTheme(th.id),
    onSuccess: async () => {
      notify(t('theme.deleted'))
      await qc.invalidateQueries({ queryKey: studioKeys.themes() })
    },
    onError,
  })
  const copy = useMutation({
    mutationFn: (th: StudioTheme) => {
      const name = copyName(
        th.name,
        t('theme.copy_suffix'),
        themes.map((x) => x.name),
      )
      return createTheme(themePayload({ ...themeValues(th), name }))
    },
    onSuccess: async (saved) => {
      notify(t('theme.duplicated', { name: saved.name }))
      await qc.invalidateQueries({ queryKey: studioKeys.themes() })
    },
    onError,
  })

  const edit = (item: GalleryItem): void => {
    setPromo(null)
    setEditing(item.kind === 'mine' ? { theme: item.theme } : { initial: item.kind === 'strong' ? { ...itemValues(item), name: '' } : itemValues(item) })
  }
  const closeEditor = (): void => {
    setEditing(null)
    // Düzenleyici sökülünce odak "yeni tema" düğmesine döner.
    requestAnimationFrame(() => addRef.current?.focus())
  }
  const inUse = (th: StudioTheme): void => {
    onError(new ApiError('theme_in_use', 409, null, { usage_count: th.usage_count }))
  }

  if (editing !== null) return <ThemeEditor {...editing} onDone={closeEditor} onCancel={closeEditor} />
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-extrabold">{t('theme.title')}</h1>
        <button
          ref={addRef}
          type="button"
          className={`${btnPrimary} ml-auto`}
          onClick={() => {
            setEditing({})
          }}
        >
          {t('theme.add')}
        </button>
      </div>

      {query.isPending && (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )}
      {query.isError && (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className={errorCls}>{errorText(i18n, isApiError(query.error) ? query.error.code : 'unknown')}</p>
          <button
            type="button"
            className={btnSecondary}
            onClick={() => {
              void query.refetch()
            }}
          >
            {t('status.retry')}
          </button>
        </div>
      )}
      {query.isSuccess && (
        <ThemeGallery
          themes={themes}
          action={t('theme.gallery.open')}
          onOpen={setPromo}
          onMineMenu={(e, th) => {
            openMenu(e, th.name, [
              {
                label: t('theme.edit_short'),
                onSelect: () => {
                  edit({ kind: 'mine', theme: th })
                },
              },
              {
                label: t('theme.duplicate'),
                disabled: copy.isPending,
                onSelect: () => {
                  copy.mutate(th)
                },
              },
              {
                label: t('theme.delete'),
                disabled: remove.isPending,
                ...(th.usage_count > 0 ? {} : { confirm: { message: t('theme.delete_confirm', { name: th.name }), yes: t('theme.delete_yes') } }),
                onSelect: () => {
                  if (th.usage_count > 0) inUse(th)
                  else remove.mutate(th)
                },
              },
            ])
          }}
          mineActions={(th) => (
            <>
              <button
                type="button"
                className={btnSecondary}
                aria-label={t('theme.edit_named', { name: th.name })}
                onClick={() => {
                  edit({ kind: 'mine', theme: th })
                }}
              >
                {t('theme.edit_short')}
              </button>
              <button
                type="button"
                className={btnSecondary}
                aria-label={t('theme.duplicate_named', { name: th.name })}
                disabled={copy.isPending}
                onClick={() => {
                  copy.mutate(th)
                }}
              >
                {t('theme.duplicate')}
              </button>
              {th.usage_count > 0 ? (
                <button
                  type="button"
                  className={btnDanger}
                  aria-label={t('theme.delete_named', { name: th.name })}
                  onClick={() => {
                    inUse(th)
                  }}
                >
                  {t('theme.delete')}
                </button>
              ) : (
                <ConfirmInline
                  label={t('theme.delete')}
                  ariaLabel={t('theme.delete_named', { name: th.name })}
                  message={t('theme.delete_confirm', { name: th.name })}
                  confirmLabel={t('theme.delete_yes')}
                  pending={remove.isPending}
                  onConfirm={() => {
                    remove.mutate(th)
                  }}
                />
              )}
            </>
          )}
        />
      )}
      {promo !== null && (
        <ThemePromo
          item={promo}
          onClose={() => {
            setPromo(null)
          }}
          onEdit={edit}
        />
      )}
    </div>
  )
}
