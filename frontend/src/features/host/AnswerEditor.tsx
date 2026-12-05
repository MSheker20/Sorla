import { useState, type SyntheticEvent, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { hostDeleteAnswer, hostSubmitAnswer } from '@/api/client'
import type { HostQuestion, HostSession, HostTeam } from '@/api/types'

import { hostOverrideAnswer } from './hostApi'
import { pickText } from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { btnDanger, btnPrimary, btnSecondary, inputCls } from './ui'

interface AnswerEditorProps {
  session: HostSession
  question: HostQuestion
  team: HostTeam
  locales: readonly string[]
  runner: HostRunner
  onClose: () => void
  /** Klavyeden açıldıysa (A–F / Delete): ön seçili şık ve gerekçe alanına odak. */
  initialOption?: string
  focusReason?: boolean
}

/** Grup başına şık seçimi. Mevcut cevap varsa override (neden zorunlu), yoksa yeni cevap. */
export function AnswerEditor({ session, question, team, locales, runner, onClose, initialOption, focusReason = false }: AnswerEditorProps): JSX.Element {
  const { t } = useTranslation('host')
  const existing = team.answer
  const [optionId, setOptionId] = useState(initialOption ?? existing?.option_id ?? '')
  const [reason, setReason] = useState('')
  const overriding = existing !== null
  const reasonOk = !overriding || (reason.trim().length >= 1 && reason.length <= 200)
  const canSubmit = optionId !== '' && reasonOk && !(overriding && optionId === existing.option_id)

  const submit = (e: SyntheticEvent): void => {
    e.preventDefault()
    if (!canSubmit) return
    const key = `answer:${team.id}:${optionId}`
    void runner
      .run(key, async (requestId) => {
        if (overriding) {
          await hostOverrideAnswer(session.id, { sqId: question.sq_id, teamId: team.id, optionId, reason: reason.trim() }, requestId)
        } else {
          await hostSubmitAnswer(session.id, { sqId: question.sq_id, teamId: team.id, optionId }, requestId)
        }
      })
      .then((ok) => {
        if (ok) onClose()
      })
  }

  const remove = (): void => {
    if (!overriding || !reasonOk || reason.trim() === '') return
    void runner
      .run(`answer-delete:${team.id}`, async () => {
        await hostDeleteAnswer(session.id, { sqId: question.sq_id, teamId: team.id, reason: reason.trim() })
      })
      .then((ok) => {
        if (ok) onClose()
      })
  }

  const fieldName = `answer-${team.id}`
  return (
    <form className="mt-2 flex flex-col gap-2 rounded-1 border-(length:--bw-1) border-line p-3" onSubmit={submit}>
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-semibold">{overriding ? t('answer.override_legend') : t('answer.legend')}</legend>
        {question.options.map((opt) => (
          <label key={opt.id} className="flex min-h-[2.75rem] cursor-pointer items-center gap-3 rounded-1 px-2 hover:bg-paper-2">
            <input
              type="radio"
              name={fieldName}
              value={opt.id}
              checked={optionId === opt.id}
              className="size-5 accent-accent"
              onChange={() => {
                setOptionId(opt.id)
              }}
            />
            <span className="font-mono font-bold">{opt.label}</span>
            <span className="min-w-0 truncate text-sm">{pickText(opt.text, locales)}</span>
          </label>
        ))}
      </fieldset>
      {overriding && (
        <>
          <label htmlFor={`${fieldName}-reason`} className="text-sm font-semibold">
            {t('answer.reason')}
          </label>
          <input
            id={`${fieldName}-reason`}
            className={inputCls}
            autoFocus={focusReason}
            maxLength={200}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value)
            }}
          />
        </>
      )}
      <div className="flex gap-2">
        <button type="submit" className={btnPrimary} disabled={!canSubmit || runner.pending !== null}>
          {overriding ? t('answer.override') : t('answer.save')}
        </button>
        {overriding && (
          <button type="button" className={btnDanger} disabled={reason.trim() === '' || runner.pending !== null} onClick={remove}>
            {t('answer.delete')}
          </button>
        )}
        <button type="button" className={btnSecondary} onClick={onClose}>
          {t('confirm.cancel')}
        </button>
      </div>
    </form>
  )
}
