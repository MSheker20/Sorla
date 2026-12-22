import { useMutation } from '@tanstack/react-query'
import { useId, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { ApiError, isApiError } from '@/api/client'
import type { Quiz } from '@/api/types'
import { Dialog } from '@/components/Dialog'
import { Icon } from '@/components/Icon'
import { optionPos } from '@/components/optionPos'

import { optionLetter } from './contentLogic'
import { ErrorAlert } from './ErrorAlert'
import { parseQuestions, pasteProblem, questionsCsvFile, questionsText, type PastedQuestion } from './pasteLogic'
import { importQuestions } from './studioApi'
import { btnIcon, btnPrimary, helpCls } from './ui'

interface Props {
  quiz: Quiz
  /** Yazılan soruların kimlikleri; pencere eksik kaldıysa açık durur. */
  onAdded: (ids: readonly string[]) => Promise<void>
  onClose: () => void
}

/** İçe aktarma reddinin asıl nedeni rapordaki ilk satırdadır (ör. soru sınırı). */
function reason(err: unknown): unknown {
  const rows = isApiError(err) && err.code === 'import_invalid' ? (err.details?.errors as { code?: string }[] | undefined) : undefined
  const code = rows?.[0]?.code
  return code === undefined ? err : new ApiError(code, 422)
}

/** "Metin yapıştır" (DESIGN §5.4): metin solda, ayrılan sorular sağda; tam olanlar eklenir, eksikler pencerede kalır. */
export function PasteDialog({ quiz, onAdded, onClose }: Props): JSX.Element {
  const { t } = useTranslation('studio')
  const uid = useId()
  const [source, setSource] = useState('')
  const [list, setList] = useState<PastedQuestion[]>([])
  const read = (text: string): void => {
    setSource(text)
    setList(parseQuestions(text))
  }
  const ready = list.filter((q) => pasteProblem(q) === null)
  const missing = list.filter((q) => pasteProblem(q) !== null)
  const add = useMutation({
    mutationFn: () => importQuestions(quiz.id, questionsCsvFile(ready, quiz.default_locale), 'commit'),
    onSuccess: async (report) => {
      if (missing.length === 0) onClose()
      else {
        setSource(questionsText(missing))
        setList(missing)
      }
      await onAdded(report.question_ids ?? [])
    },
  })

  return (
    <Dialog
      title={t('paste.title')}
      onClose={onClose}
      className="max-w-[65rem] gap-0! overflow-hidden!"
      hero={
        <div className="flex items-center gap-3 border-b-(length:--bw-1) border-edge px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-extrabold">{t('paste.title')}</h2>
            <p className={`${helpCls} max-md:hidden`}>{t('paste.help')}</p>
          </div>
          <button type="button" className={btnIcon} aria-label={t('common.close')} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
      }
    >
      <div className="grid min-h-0 flex-1 md:grid-cols-2 max-md:overflow-y-auto">
        <div className="flex min-w-0 flex-col gap-2 p-5">
          <div className="flex min-h-8.5 items-center gap-3">
            <label htmlFor={`${uid}-src`} className="flex-1 font-semibold">
              {t('paste.source')}
            </label>
            <button
              type="button"
              className="min-h-8.5 text-sm underline underline-offset-4"
              onClick={() => {
                read(t('paste.sample_text'))
              }}
            >
              {t('paste.sample')}
            </button>
          </div>
          <textarea
            id={`${uid}-src`}
            data-autofocus=""
            spellCheck={false}
            lang={quiz.default_locale}
            className="h-[min(52dvh,27rem)] w-full resize-none rounded-2 border-(length:--bw-1) border-field-edge bg-field p-3.5 text-md placeholder:text-ink-muted max-md:h-[24dvh]"
            placeholder={t('paste.placeholder')}
            value={source}
            onChange={(e) => {
              read(e.target.value)
            }}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-2 border-edge bg-paper-2 p-5 max-md:border-t-(length:--bw-1) md:border-l-(length:--bw-1)">
          <h3 className="flex min-h-8.5 items-center font-semibold">{t('question.list')}</h3>
          {/* Kaydırılan bölge klavyeyle de kaydırılabilsin. */}
          <div tabIndex={0} role="region" aria-label={t('paste.found')} className="flex flex-col gap-2.5 rounded-1 md:h-[min(52dvh,27rem)] md:overflow-y-auto">
            {list.length === 0 && <p className={helpCls}>{t(source.trim() === '' ? 'paste.empty' : 'paste.none')}</p>}
            {list.map((q, i) => {
              const problem = pasteProblem(q)
              return (
                <article key={i} className="flex flex-col gap-2 rounded-2 border-(length:--bw-1) border-edge bg-paper p-3.5">
                  <h4 className="font-bold">
                    {i + 1}. {q.text || t('paste.no_text')}
                  </h4>
                  {problem !== null && <p className="text-sm font-semibold text-warn">{t(`paste.problem.${problem}`)}</p>}
                  <div role="group" aria-label={t('question.options')} className="grid gap-1.5 sm:grid-cols-2">
                    {q.options.map((o, j) => {
                      const on = q.correct === j
                      return (
                        <button
                          key={j}
                          type="button"
                          aria-pressed={on}
                          className={`flex min-h-10.5 min-w-0 items-center gap-2 rounded-1 border-(length:--bw-1) px-2.5 py-1.5 text-left text-sm ${on ? 'border-ok bg-ok/12' : 'border-edge hover:bg-hover'}`}
                          onClick={() => {
                            setList((all) => all.map((x) => (x === q ? { ...x, correct: j } : x)))
                          }}
                        >
                          <span data-opt={String(optionPos(j))} className="grid size-6.5 shrink-0 place-items-center rounded-[0.4375rem] bg-opt text-xs font-bold text-opt-on">
                            {optionLetter(j)}
                          </span>
                          <span className="min-w-0 flex-1 wrap-anywhere">{o}</span>
                          {on && <Icon name="check" className="size-4.5 text-ok" />}
                        </button>
                      )
                    })}
                  </div>
                </article>
              )
            })}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3 border-t-(length:--bw-1) border-edge px-5 py-3.5">
        <div className="min-w-0 flex-1">
          <p aria-live="polite" className={`text-sm ${missing.length > 0 ? 'font-semibold text-warn' : 'text-ink-muted'}`}>
            {list.length > 0 && t('paste.count', { count: list.length })}
            {missing.length > 0 && `, ${t('paste.missing', { count: missing.length })}`}
          </p>
          <ErrorAlert error={reason(add.error)} />
        </div>
        <button
          type="button"
          className={btnPrimary}
          disabled={ready.length === 0 || add.isPending}
          onClick={() => {
            add.mutate()
          }}
        >
          <Icon name="plus" className="size-4.5" />
          {ready.length === 0 ? t('paste.add') : t('paste.add_n', { count: ready.length })}
        </button>
      </div>
    </Dialog>
  )
}
