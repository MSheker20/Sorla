import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { startTransition, useRef, useState, ViewTransition, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { StudioTheme } from '@/api/types'
import { isHexColor } from '@/lib/theme'
import { isThemeStyle } from '@/themes'

import { COLOR_KEYS, type RawColors } from './contrastLogic'
import { ConfirmInline } from './ConfirmInline'
import { useContextMenu } from './menuContext'
import { errorText, studioText } from './errorText'
import { emptyThemeValues, MAX_THEME_NAME, themeValues } from './themeLogic'
import { mediaErrorText } from './mediaHooks'
import { deleteTheme, listThemes, studioKeys } from './studioApi'
import { ThemeEditor } from './ThemeEditor'
import { THEME_TEMPLATES, type ThemeTemplate } from './themeTemplates'
import { useToast } from './toastContext'
import { btnPrimary, btnSecondary, errorCls, helpCls, panelCls } from './ui'

type Editing = { kind: 'new'; template?: ThemeTemplate; copy?: StudioTheme } | { kind: 'edit'; id: string } | null

/** Kopya adı sunucu sınırında kalır. */
function copyName(name: string, suffix: string): string {
  return `${Array.from(name).slice(0, MAX_THEME_NAME - Array.from(suffix).length - 1).join('')} ${suffix}`
}

/** Rota: /studio/themes — tema kütüphanesi: liste, oluştur/düzenle, sil. */
export default function ThemesPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const query = useQuery({
    queryKey: studioKeys.themes(),
    queryFn: listThemes,
    retry: false,
  })
  const [editing, setEditing] = useState<Editing>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const openMenu = useContextMenu()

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

      {editing?.kind === 'new' && (
        <ThemeEditor
          key={editing.template?.id ?? editing.copy?.id ?? 'blank'}
          {...(editing.copy !== undefined
            ? { initial: { ...themeValues(editing.copy), name: copyName(editing.copy.name, t('theme.copy_suffix')) } }
            : editing.template === undefined
            ? {}
            : {
                initial: {
                  ...emptyThemeValues(),
                  name: studioText(i18n, `theme.template.${editing.template.id}`),
                  colors: { ...editing.template.colors },
                },
                morphName: `theme-${editing.template.id}`,
              })}
          onDone={closeEditor}
          onCancel={closeEditor}
        />
      )}
      {editing?.kind === 'edit' && editTheme !== undefined && (
        <ThemeEditor key={editTheme.id} theme={editTheme} onDone={closeEditor} onCancel={closeEditor} />
      )}

      {editing === null && (
        <section aria-labelledby="theme-templates" className="flex flex-col gap-3">
          <h2 id="theme-templates" className="text-lg font-bold">
            {t('theme.templates')}
          </h2>
          <p className={helpCls}>{t('theme.templates_help')}</p>
          <ul className="grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-4">
            {THEME_TEMPLATES.map((tpl) => {
              const name = studioText(i18n, `theme.template.${tpl.id}`)
              return (
                <li key={tpl.id} className={`${panelCls} flex flex-col gap-3`}>
                  <ViewTransition name={`theme-${tpl.id}`} share="morph" default="none">
                    <TemplatePreview colors={tpl.colors} label={t('theme.template_card', { name })} />
                  </ViewTransition>
                  <p className="font-semibold">{name}</p>
                  <button
                    type="button"
                    className={btnSecondary}
                    aria-label={t('theme.template_use', { name })}
                    onClick={() => {
                      // Geçiş olarak açılır: şablon kartı düzenleyicinin önizlemesine büyür.
                      startTransition(() => {
                        setEditing({ kind: 'new', template: tpl })
                      })
                    }}
                  >
                    {t('theme.add')}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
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
            <li
              key={th.id}
              className={`${panelCls} flex flex-wrap items-center gap-4`}
              onContextMenu={(e) => {
                openMenu(e, th.name, [
                  // Hazır temalar salt okunurdur; kopyası düzenlenir.
                  ...(th.system
                    ? []
                    : [
                        {
                          label: t('theme.edit_short'),
                          disabled: editing !== null,
                          onSelect: () => {
                            setEditing({ kind: 'edit', id: th.id })
                          },
                        },
                      ]),
                  {
                    label: t('theme.duplicate'),
                    disabled: editing !== null,
                    onSelect: () => {
                      setEditing({ kind: 'new', copy: th })
                    },
                  },
                  ...(th.system
                    ? []
                    : [
                        {
                          label: t('theme.delete'),
                          disabled: remove.isPending,
                          confirm: { message: t('theme.delete_confirm', { name: th.name }), yes: t('theme.delete_yes') },
                          onSelect: () => {
                            remove.mutate(th)
                          },
                        },
                      ]),
                ])
              }}
            >
              <div className="flex shrink-0 gap-1" aria-hidden="true">
                {COLOR_KEYS.map((k) => {
                  const hex = th.colors[k]
                  return typeof hex === 'string' && isHexColor(hex) ? (
                    <span
                      key={k}
                      className="size-5 rounded-1 border-(length:--bw-1) border-line"
                      style={{ backgroundColor: hex }}
                    />
                  ) : null
                })}
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-semibold">
                  <span className="truncate">{th.name}</span>
                  {th.system && (
                    <span className="shrink-0 rounded-1 border-(length:--bw-1) border-ink px-2 py-0.5 text-xs font-bold">
                      {t('theme.system_badge')}
                    </span>
                  )}
                </p>
                <p className={helpCls}>
                  {studioText(i18n, `theme.style_name.${isThemeStyle(th.style) ? th.style : 'stamp'}`)} · {studioText(i18n, `theme.font_${th.font_family}`)} ·{' '}
                  {th.system ? t('theme.system_help') : t('theme.usage', { count: th.usage_count })}
                </p>
              </div>
              {/* Hazır temalar ortaktır ve salt okunurdur (S42). */}
              {!th.system && (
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
              )}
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

/** Şablon kartı küçük önizlemesi: zemin, yüzey, metin ve birincil düğme. Şablon hex verisidir; token dışı renk burada serbesttir. */
function TemplatePreview({ colors, label }: { colors: RawColors; label: string }): JSX.Element {
  return (
    <div
      role="img"
      aria-label={label}
      className="flex aspect-video flex-col justify-between rounded-2 border-(length:--bw-1) border-line p-3"
      style={{ backgroundColor: colors.background, color: colors.text }}
    >
      <p className="text-lg leading-none font-extrabold">Aa</p>
      <div className="rounded-1 px-2 py-1 text-xs" style={{ backgroundColor: colors.surface }}>
        ▲ ◆ ● ■
      </div>
      <span
        className="self-start rounded-1 px-2 py-0.5 text-xs font-bold"
        style={{
          backgroundColor: colors.primary,
          color: colors.on_primary,
          outline: `2px solid ${colors.accent}`,
        }}
      >
        OK
      </span>
    </div>
  )
}
