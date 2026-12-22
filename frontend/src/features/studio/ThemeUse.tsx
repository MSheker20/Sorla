import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { LocalizedText } from '@/api/types'

import { competitionKeys, listCompetitions, patchCompetition } from './competitionApi'
import { errorText } from './errorText'
import { listQuizzes, patchQuiz, studioKeys } from './studioApi'
import { resolveText } from './studioLogic'
import type { GalleryItem } from './themeCatalog'
import { useToast } from './toastContext'
import { btnPrimary, btnSecondary, errorCls, helpCls, labelCls } from './ui'
import { useThemeId } from './useThemeId'

interface Target {
  kind: 'quiz' | 'competition'
  id: string
  title: LocalizedText
}

/** İmleçli listenin bütün sayfaları. */
async function allPages<T>(load: (cursor: string | null) => Promise<{ items: T[]; next_cursor: string | null }>): Promise<T[]> {
  const out: T[] = []
  let cursor: string | null = null
  do {
    const page: { items: T[]; next_cursor: string | null } = await load(cursor)
    out.push(...page.items)
    cursor = page.next_cursor
  } while (cursor !== null)
  return out
}

/** Tanıtım penceresinde "Quiz'de kullan": quiz ya da yarışma seçilir, teması hemen değişir. Açılmış oyunlar değişmez. */
export function ThemeUse({ item, name, onDone, onBack }: { item: GalleryItem; name: string; onDone: () => void; onBack: () => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const qc = useQueryClient()
  const notify = useToast()
  const themeId = useThemeId()
  const headRef = useRef<HTMLParagraphElement>(null)
  const [target, setTarget] = useState<Target | null>(null)
  // Açan düğme yerini bu listeye bıraktı; odak boşa düşmesin.
  useEffect(() => {
    headRef.current?.focus()
  }, [])
  const query = useQuery({
    queryKey: ['studio', 'theme-targets'],
    queryFn: async (): Promise<Target[]> => {
      const [quizzes, competitions] = await Promise.all([allPages((cursor) => listQuizzes({ cursor })), allPages((cursor) => listCompetitions({ cursor }))])
      return [...quizzes.map((q) => ({ kind: 'quiz' as const, id: q.id, title: q.title })), ...competitions.map((c) => ({ kind: 'competition' as const, id: c.id, title: c.title }))]
    },
    staleTime: 0,
    retry: false,
  })
  const titleOf = (x: Target): string => resolveText(x.title, [i18n.language, 'tr', 'en']) || t(x.kind === 'quiz' ? 'quizzes.untitled' : 'competitions.untitled')

  const apply = useMutation({
    mutationFn: async (x: Target): Promise<void> => {
      const theme_id = await themeId(item)
      if (x.kind === 'quiz') await patchQuiz(x.id, { theme_id })
      else await patchCompetition(x.id, { theme_id })
    },
    onSuccess: async (_, x) => {
      notify(t('theme.use.done', { title: titleOf(x), name }))
      onDone()
      await Promise.all([studioKeys.quizzes(), competitionKeys.all(), studioKeys.themes()].map((queryKey) => qc.invalidateQueries({ queryKey })))
    },
  })
  const error = query.error ?? apply.error

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <p ref={headRef} id={`${uid}-h`} tabIndex={-1} className={`${labelCls} focus:outline-none`}>
        {t('theme.use.where')}
      </p>
      {query.isPending && (
        <p role="status" className={helpCls}>
          {t('status.loading')}
        </p>
      )}
      {query.data?.length === 0 && <p className={helpCls}>{t('theme.use.empty')}</p>}
      {query.data !== undefined && query.data.length > 0 && (
        <>
          <div role="radiogroup" aria-labelledby={`${uid}-h`} className="-m-1 flex max-h-72 flex-col gap-2 overflow-y-auto p-1">
            {query.data.map((x) => (
              <label
                key={x.id}
                className="flex min-h-11 shrink-0 cursor-pointer items-center gap-3 rounded-1 border-(length:--bw-2) border-line px-3 py-2 has-checked:border-accent has-checked:bg-paper-2"
              >
                <input
                  type="radio"
                  name={uid}
                  className="size-5 shrink-0 accent-accent"
                  checked={target?.id === x.id}
                  onChange={() => {
                    setTarget(x)
                  }}
                />
                <span className="min-w-0">
                  <span className="block font-semibold wrap-anywhere">{titleOf(x)}</span>
                  <span className={helpCls}>{t(x.kind === 'quiz' ? 'theme.use.quiz' : 'theme.use.competition')}</span>
                </span>
              </label>
            ))}
          </div>
          <p className={helpCls}>{t('theme.use.note')}</p>
        </>
      )}
      <div aria-live="assertive" className="empty:hidden">
        {error !== null && <p className={errorCls}>{errorText(i18n, isApiError(error) ? error.code : 'unknown')}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={btnPrimary}
          disabled={target === null || apply.isPending}
          onClick={() => {
            if (target !== null) apply.mutate(target)
          }}
        >
          {t('theme.use.apply')}
        </button>
        <button type="button" className={btnSecondary} onClick={onBack}>
          {t('theme.use.back')}
        </button>
      </div>
    </div>
  )
}
