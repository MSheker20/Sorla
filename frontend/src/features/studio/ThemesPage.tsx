import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'

import { ApiError, isApiError } from '@/api/client'
import type { StudioTheme } from '@/api/types'
import { Icon } from '@/components/Icon'

import { ConfirmInline } from './ConfirmInline'
import { errorText } from './errorText'
import { mediaErrorText } from './mediaHooks'
import { useContextMenu } from './menuContext'
import { PageTitle } from './PageTitle'
import { createTheme, deleteTheme, listThemes, studioKeys } from './studioApi'
import type { GalleryItem } from './themeCatalog'
import { ThemeGallery } from './ThemeGallery'
import { copyName, themePayload, themeValues } from './themeLogic'
import { ThemePromo } from './ThemePromo'
import { useToast } from './toastContext'
import { btnDanger, btnPrimary, btnSecondary, errorCls } from './ui'

/** Rota: /studio/themes — tema galerisi, tanıtım penceresi (DESIGN §5.4). */
export default function ThemesPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const navigate = useNavigate()
  const openMenu = useContextMenu()
  const query = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes, retry: false })
  const [promo, setPromo] = useState<GalleryItem | null>(null)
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
    void navigate(
      item.kind === 'mine' ? `/studio/themes/${item.theme.id}` : item.kind === 'sorla' ? `/studio/themes/new?color=${item.color.id}` : `/studio/themes/new?style=${item.theme.style}`,
    )
  }
  const inUse = (th: StudioTheme): void => {
    onError(new ApiError('theme_in_use', 409, null, { usage_count: th.usage_count }))
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <PageTitle>{t('theme.title')}</PageTitle>
        <Link to="/studio/themes/new" className={`${btnPrimary} ml-auto`}>
          <Icon name="plus" className="size-4.5" />
          {t('theme.add')}
        </Link>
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
                icon: 'edit',
                label: t('theme.edit_short'),
                onSelect: () => {
                  edit({ kind: 'mine', theme: th })
                },
              },
              {
                icon: 'copy',
                label: t('theme.duplicate'),
                disabled: copy.isPending,
                onSelect: () => {
                  copy.mutate(th)
                },
              },
              {
                icon: 'trash',
                tone: 'danger',
                group: true,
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
