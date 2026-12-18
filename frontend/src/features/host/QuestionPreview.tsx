import { formatDecimal } from '@/lib/decimal'
import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostQuestion } from '@/api/types'
import { RichText } from '@/components/RichText'

import { pickText } from './hostLogic'

interface QuestionPreviewProps {
  question: HostQuestion
  locales: readonly string[]
  optionCounts: Record<string, number>
}

/**
 * Soru önizlemesi. Doğru şık varsayılan PERDELİdir (DESIGN §5.2); dokununca açılır.
 * Üst bileşen `key` ile soru/durum değişince bileşeni sıfırlar (yeniden perdelenir).
 */
export function QuestionPreview({ question, locales, optionCounts }: QuestionPreviewProps): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const [unveiled, setUnveiled] = useState(false)
  const passage = pickText(question.passage, locales)

  return (
    <section aria-label={t('question.label')} className="rounded-2 border-(length:--bw-1) border-line bg-paper-2 p-4">
      <p className="font-mono text-sm text-ink-muted">
        {question.tiebreak_team_ids != null ? t('question.tiebreak') : t('question.ordinal', { n: question.ordinal, total: question.total })} · {t('question.points', { count: question.points })} ·{' '}
        {t(`question.mode.${question.answer_mode === 'host' || question.answer_mode === 'both' ? question.answer_mode : 'players'}`)}
      </p>
      <h2 className="mt-2 text-xl font-semibold"><RichText text={pickText(question.text, locales)} /></h2>
      {passage !== '' && <p className="mt-2 whitespace-pre-line text-ink-muted"><RichText text={passage} /></p>}
      <ol className="mt-4 grid gap-2 md:grid-cols-2">
        {question.options.map((opt) => {
          const correct = opt.is_correct
          const veiled = correct && !unveiled
          return (
            <li
              key={opt.id}
              className="flex min-h-[2.75rem] items-center gap-3 rounded-1 border-(length:--bw-1) border-line px-3 py-2"
              data-correct={correct && unveiled ? 'true' : undefined}
            >
              <span className="font-mono font-bold">{opt.label}</span>
              {veiled ? (
                <span
                  role="img"
                  aria-label={t('question.veiled')}
                  className="min-h-[1.5rem] flex-1 rounded-1 bg-[repeating-linear-gradient(45deg,var(--c-line)_0_4px,transparent_4px_8px)]"
                />
              ) : (
                <span className="min-w-0 flex-1"><RichText text={pickText(opt.text, locales)} /></span>
              )}
              {correct && (
                <button
                  type="button"
                  aria-pressed={unveiled}
                  className="min-h-[2.75rem] shrink-0 rounded-1 border-(length:--bw-1) border-ink px-3 text-sm font-semibold hover:bg-paper-2"
                  onClick={() => {
                    setUnveiled((v) => !v)
                  }}
                >
                  {unveiled ? t('question.hide_correct') : t('question.show_correct')}
                </button>
              )}
              {unveiled && correct && <span className="font-bold text-ok">{t('question.correct')}</span>}
              {(optionCounts[opt.id] ?? 0) > 0 && (
                <span className="shrink-0 font-mono text-sm text-ink-muted">{optionCounts[opt.id]}</span>
              )}
            </li>
          )
        })}
      </ol>
      {question.type === 'numeric' && question.correct_value !== undefined && (
        <p className="mt-4 flex min-h-[2.75rem] items-center gap-3 rounded-1 border-(length:--bw-1) border-line px-3 py-2">
          <span className="font-semibold">{t('question.correct_value')}</span>
          {unveiled ? (
            <span className="flex-1 font-mono font-bold text-ok tabular-nums">{formatDecimal(question.correct_value, i18n.language)}</span>
          ) : (
            <span
              role="img"
              aria-label={t('question.veiled')}
              className="min-h-[1.5rem] flex-1 rounded-1 bg-[repeating-linear-gradient(45deg,var(--c-line)_0_4px,transparent_4px_8px)]"
            />
          )}
          <button
            type="button"
            aria-pressed={unveiled}
            className="min-h-[2.75rem] shrink-0 rounded-1 border-(length:--bw-1) border-ink px-3 text-sm font-semibold hover:bg-paper-2"
            onClick={() => {
              setUnveiled((v) => !v)
            }}
          >
            {unveiled ? t('question.hide_correct') : t('question.show_correct')}
          </button>
        </p>
      )}
    </section>
  )
}
