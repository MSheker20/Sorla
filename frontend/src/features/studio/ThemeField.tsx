import { useMutation, useQuery } from '@tanstack/react-query'
import { useId, useState, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/Dialog'

import { studioText } from './errorText'
import { mediaErrorText } from './mediaHooks'
import { listThemes, studioKeys } from './studioApi'
import { isLegacyTheme, itemStyle, itemTheme, SORLA_COLORS, themeName, type GalleryItem } from './themeCatalog'
import { ThemeGallery, ThemeThumb } from './ThemeGallery'
import { btnSecondary, errorCls, helpCls, labelCls } from './ui'
import { useThemeId } from './useThemeId'

interface Props {
  /** '' = yerleşik Sorla. */
  value: string
  onChange: (themeId: string) => void
  label?: string
  help?: string
  /** Yerleşik Sorla da bir tema kaydı olarak seçilsin (useThemeId). */
  needsRecord?: boolean
  /** "Temayı değiştir"in yanındaki ek düğme. */
  children?: ReactNode
}

/** Quiz ve yarışma ayarındaki, soru editöründeki tema alanı (DESIGN §5.4): seçili temanın küçük hâli ve galeri penceresi. */
export function ThemeField({ value, onChange, label, help, needsRecord = false, children }: Props): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const themeId = useThemeId(needsRecord)
  const [open, setOpen] = useState(false)
  const query = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes, retry: false })
  const themes = query.data ?? []
  const pick = useMutation({
    mutationFn: themeId,
    onSuccess: (id) => {
      onChange(id ?? '')
      setOpen(false)
    },
  })

  const theme = themes.find((th) => th.id === value)
  const item: GalleryItem | null =
    value === '' ? { kind: 'sorla', color: SORLA_COLORS[0] } : theme === undefined ? null : { kind: theme.system ? 'strong' : 'mine', theme }
  const legacy = theme !== undefined && isLegacyTheme(theme)
  const name =
    item === null
      ? t(query.isPending ? 'status.loading' : 'form.theme_unknown')
      : theme !== undefined
        ? themeName(i18n, theme)
        : studioText(i18n, 'theme.style_name.stamp')

  return (
    <div role="group" aria-labelledby={`${uid}-h`} className="flex flex-col gap-2">
      <p id={`${uid}-h`} className={labelCls}>
        {label ?? t('form.theme')}
      </p>
      <div className="flex max-w-3xl flex-col gap-4 rounded-2 border-(length:--bw-2) border-edge bg-paper-2 p-4 sm:flex-row sm:items-center">
        {item !== null && (
          <div className="w-full shrink-0 sm:w-72">
            <ThemeThumb theme={itemTheme(item)} />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
          <div>
            <p className="text-md font-bold wrap-anywhere">{name}</p>
            {item !== null && <p className={helpCls}>{legacy ? t('form.theme_legacy') : studioText(i18n, `theme.style_desc.${itemStyle(item)}`)}</p>}
          </div>
          <div className="flex flex-wrap gap-3">
          <button
            type="button"
            aria-haspopup="dialog"
            className={btnSecondary}
            disabled={!query.isSuccess}
            onClick={() => {
              pick.reset()
              setOpen(true)
            }}
          >
            {t('form.theme_change')}
          </button>
          {children}
          </div>
        </div>
      </div>
      <p className={query.isError ? errorCls : helpCls}>{query.isError ? t('form.theme_load_failed') : (help ?? t('form.theme_help'))}</p>
      {open && (
        <Dialog
          title={t('form.theme_pick')}
          className="max-w-6xl"
          onClose={() => {
            setOpen(false)
          }}
        >
          <ThemeGallery
            themes={themes}
            action={t('theme.gallery.pick')}
            isSelected={(it) => (it.kind === 'sorla' ? value === '' && it.color.id === SORLA_COLORS[0].id : it.theme.id === value)}
            onOpen={(it) => {
              if (!pick.isPending) pick.mutate(it)
            }}
          />
          <div className="sticky -bottom-6 z-(--z-sticky) -mx-6 -mb-6 flex flex-wrap items-center justify-end gap-3 border-t-2 border-edge bg-paper p-3">
            <div aria-live="assertive" className="min-w-0 flex-1">
              {pick.isError && <p className={errorCls}>{mediaErrorText(i18n, pick.error)}</p>}
            </div>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => {
                setOpen(false)
              }}
            >
              {t('common.cancel')}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
