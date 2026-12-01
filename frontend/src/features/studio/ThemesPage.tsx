import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { StudioTheme } from '@/api/types'
import { isHexColor } from '@/lib/theme'

import { COLOR_KEYS } from './contrastLogic'
import { ConfirmInline } from './ConfirmInline'
import { errorText, studioText } from './errorText'
import { mediaErrorText } from './mediaHooks'
import { deleteTheme, listThemes, studioKeys } from './studioApi'
import { ThemeEditor } from './ThemeEditor'
import { useToast } from './toastContext'
import { btnPrimary, btnSecondary, errorCls, helpCls, panelCls } from './ui'

type Editing = { kind: 'new' } | { kind: 'edit'; id: string } | null

/** Rota: /studio/themes — tema kütüphanesi: liste, oluştur/düzenle, sil. */
export default function ThemesPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const query = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes, retry: false })
  const [editing, setEditing] = useState<Editing>(null)
  const addRef = useRef<HTMLButtonElement>(null)

  const remove = useMutation({
    mutationFn: (th: StudioTheme) => deleteTheme(th.id),
    onSuccess: async () => {
      notify(t('theme.deleted'))
      await qc.invalidateQueries({ queryKey: studioKeys.themes() })
    },
  })

  const themes = query.data ?? []
  const editTheme = editing?.kind === 'edit' ? themes.find((x) => x.id === editing.id) : undefined
  const closeEditor = (): void => {
    setEditing(null)
    // Düzenleyici sökülünce odak "yeni tema" düğmesine döner.
    requestAnimationFrame(() => addRef.current?.focus())
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-extrabold">{t('theme.title')}</h1>
        <button
          ref={addRef}
          type="button"
          className={`${btnPrimary} ml-auto`}
          disabled={editing !== null}
          onClick={() => {
            setEditing({ kind: 'new' })
          }}
        >
          {t('theme.add')}
        </button>
      </div>
      <p className={helpCls}>{t('theme.intro')}</p>

      {editing?.kind === 'new' && <ThemeEditor onDone={closeEditor} onCancel={closeEditor} />}
      {editing?.kind === 'edit' && editTheme !== undefined && (
        <ThemeEditor key={editTheme.id} theme={editTheme} onDone={closeEditor} onCancel={closeEditor} />
      )}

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
      {query.isSuccess && themes.length === 0 && <p className={helpCls}>{t('theme.empty')}</p>}
      {themes.length > 0 && (
        <ul className="flex flex-col gap-3" aria-label={t('theme.list')}>
          {themes.map((th) => (
            <li key={th.id} className={`${panelCls} flex flex-wrap items-center gap-4`}>
              <div className="flex shrink-0 gap-1" aria-hidden="true">
                {COLOR_KEYS.map((k) => {
                  const hex = th.colors[k]
                  return typeof hex === 'string' && isHexColor(hex) ? (
                    <span key={k} className="size-5 rounded-1 border-(length:--bw-1) border-line" style={{ backgroundColor: hex }} />
                  ) : null
                })}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{th.name}</p>
                <p className={helpCls}>
                  {studioText(i18n, `theme.font_${th.font_family}`)} · {t('theme.usage', { count: th.usage_count })}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={btnSecondary}
                  disabled={editing !== null}
                  aria-label={t('theme.edit_named', { name: th.name })}
                  onClick={() => {
                    setEditing({ kind: 'edit', id: th.id })
                  }}
                >
                  {t('theme.edit_short')}
                </button>
                <ConfirmInline
                  label={t('theme.delete')}
                  message={t('theme.delete_confirm', { name: th.name })}
                  confirmLabel={t('theme.delete_yes')}
                  pending={remove.isPending}
                  onConfirm={() => {
                    remove.mutate(th)
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      <div aria-live="assertive">
        {remove.isError && (
          <p role="alert" className={errorCls}>
            {mediaErrorText(i18n, remove.error)}
          </p>
        )}
      </div>
    </div>
  )
}
