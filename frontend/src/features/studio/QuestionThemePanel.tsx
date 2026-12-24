import { useMutation, useQuery } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorAlert } from './ErrorAlert'
import { QuestionScene } from './QuestionScene'
import { listThemes, studioKeys } from './studioApi'
import { SORLA_COLORS, strongThemes, themeLook, type GalleryItem } from './themeCatalog'
import { errorCls } from './ui'
import { plainSorlaTheme, useThemeId } from './useThemeId'

interface Props {
  /** Sorunun ya da slaydın etkin teması (kendi teması ya da quiz'inki); null = yerleşik Sorla. */
  themeId: string | null
  /** Küçük resimlerde görünen soru metni ve şıklar. */
  text: string
  options: readonly string[]
  onPick: (themeId: string) => Promise<unknown>
}

/**
 * Soru editörünün Tema paneli (DESIGN §5.4): bütün temalar sorunun kendi metniyle çizilir, seçim hemen yazılır.
 * Otomatik kayıttan ayrı uçtur; yazılırken sorunun metni etkilenmez.
 */
export function QuestionThemePanel({ themeId, text, options, onPick }: Props): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const resolve = useThemeId(true)
  const query = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes, retry: false })
  const pick = useMutation({ mutationFn: async (item: GalleryItem) => onPick((await resolve(item)) ?? '') })
  if (query.isPending) return <p role="status">{t('status.loading')}</p>
  if (query.isError) return <p className={errorCls}>{t('form.theme_load_failed')}</p>
  const themes = query.data
  // Sorla'nın Kâğıt rengi için açılmış kayıt ayrı kart olmaz: ilk kart odur.
  const plain = plainSorlaTheme(themes, SORLA_COLORS[0])
  const items: GalleryItem[] = [
    { kind: 'sorla', color: SORLA_COLORS[0] },
    ...strongThemes(themes).map((theme) => ({ kind: 'strong' as const, theme })),
    ...themes.filter((th) => !th.system && th !== plain).map((theme) => ({ kind: 'mine' as const, theme })),
  ]
  return (
    <>
      <ErrorAlert error={pick.error} />
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2.5 py-1">
        {items.map((item) => {
          const theme = item.kind === 'sorla' ? undefined : item.theme
          const look = themeLook(i18n, theme)
          const on = theme === undefined ? themeId === null || themeId === plain?.id : themeId === theme.id
          return (
            <li key={theme?.id ?? 'sorla'}>
              <button
                type="button"
                aria-pressed={on}
                disabled={pick.isPending}
                className="w-full rounded-2 border-(length:--bw-1) border-edge p-1 text-sm font-semibold hover:bg-hover aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-ink"
                onClick={() => {
                  pick.mutate(item)
                }}
              >
                <span className="block overflow-hidden rounded-1">
                  <QuestionScene colors={look.colors} style={look.style} text={text} options={options} />
                </span>
                <span className="block truncate pt-1.5 pb-1">{look.name}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </>
  )
}
