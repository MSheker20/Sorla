import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { Question, Quiz } from '@/api/types'

import { ErrorAlert } from './ErrorAlert'
import { invalidateContent, setQuestionValues, studioKeys } from './studioApi'
import { ThemeField } from './ThemeField'
import { useToast } from './toastContext'
import { btnSecondary, errorCls, helpCls, inputCls, labelCls } from './ui'

/**
 * Soru editörünün Tema bölmesi (DESIGN §5.4): seçim bu soruya hemen yazılır, istenirse bir soru aralığına da uygulanır.
 * Otomatik kayıttan ayrı uçtur; yazılırken sorunun metni etkilenmez.
 */
export function QuestionThemePanel({ quiz, questions, question }: { quiz: Quiz; questions: readonly Question[]; question: Question }): JSX.Element {
  const { t } = useTranslation('studio')
  const uid = useId()
  const qc = useQueryClient()
  const notify = useToast()
  const total = questions.length
  const [from, setFrom] = useState(String(questions.indexOf(question) + 1))
  const [to, setTo] = useState(String(total))
  const save = useMutation({
    mutationFn: ({ ids, themeId }: { ids: string[]; themeId: string | null }) => setQuestionValues(
        quiz.id,
        ids.map((id) => ({ id, theme_id: themeId })),
      ),
    onSuccess: async (rows, { ids }) => {
      qc.setQueryData(studioKeys.questions(quiz.id), rows)
      if (ids.length > 1) notify(t('question_theme.applied', { count: ids.length }))
      await invalidateContent(qc, quiz.id, [studioKeys.themes()])
    },
  })
  const [first, last] = [Number(from), Number(to)]
  const valid = Number.isInteger(first) && Number.isInteger(last) && first >= 1 && first <= last && last <= total
  const number = (id: string, label: string, value: string, onChange: (v: string) => void): JSX.Element => (
    <div className="flex w-28 flex-col gap-1">
      <label htmlFor={`${uid}-${id}`} className={labelCls}>
        {label}
      </label>
      <input
        id={`${uid}-${id}`}
        type="text"
        inputMode="numeric"
        className={inputCls}
        value={value}
        aria-invalid={!valid}
        aria-describedby={`${uid}-msg`}
        onChange={(e) => {
          onChange(e.target.value)
        }}
      />
    </div>
  )

  return (
    <div className="flex flex-col gap-4">
      <ErrorAlert error={save.error} />
      <ThemeField
        value={question.theme_id ?? quiz.theme_id ?? ''}
        label={t('question_theme.label')}
        help={t(question.theme_id === null ? 'question_theme.inherited' : 'question_theme.own')}
        needsRecord
        onChange={(id) => {
          save.mutate({ ids: [question.id], themeId: id })
        }}
      >
        {question.theme_id !== null && (
          <button
            type="button"
            className={btnSecondary}
            disabled={save.isPending}
            onClick={() => {
              save.mutate({ ids: [question.id], themeId: null })
            }}
          >
            {t('question_theme.reset')}
          </button>
        )}
      </ThemeField>
      {total > 1 && (
        <fieldset className="flex flex-col gap-2">
          <legend className={`${labelCls} mb-2`}>{t('question_theme.range')}</legend>
          <div className="flex flex-wrap items-end gap-3">
            {number('from', t('question_theme.from'), from, setFrom)}
            {number('to', t('question_theme.to'), to, setTo)}
            <button
              type="button"
              className={btnSecondary}
              disabled={!valid || save.isPending}
              onClick={() => {
                save.mutate({ ids: questions.slice(first - 1, last).map((q) => q.id), themeId: question.theme_id })
              }}
            >
              {t('question_theme.apply')}
            </button>
          </div>
          <p id={`${uid}-msg`} className={valid ? helpCls : errorCls}>
            {valid ? t('question_theme.range_help') : t('question_theme.range_error', { total })}
          </p>
        </fieldset>
      )}
    </div>
  )
}
