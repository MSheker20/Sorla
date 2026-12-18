import { useState, type SyntheticEvent, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostQuestion, HostSession } from '@/api/types'
import { RichText } from '@/components/RichText'

import { pickText } from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { btnDanger, btnPrimary, btnSecondary, headingCls, inputCls, panelCls } from './ui'

interface CorrectionPanelProps {
  session: HostSession
  question: HostQuestion
  locales: readonly string[]
  runner: HostRunner
  connected: boolean
}

type Mode = 'void' | 'rekey' | null

/** Açılmış soru için `void_question` (onaylı) ve `rekey` (doğru şık düzeltme); ikisi de neden ister. */
export function CorrectionPanel({ session, question, locales, runner, connected }: CorrectionPanelProps): JSX.Element {
  const { t } = useTranslation('host')
  const [mode, setMode] = useState<Mode>(null)
  const [reason, setReason] = useState('')
  const [newCorrect, setNewCorrect] = useState('')
  const reasonOk = reason.trim().length >= 1 && reason.length <= 200
  const busy = runner.pending !== null || !connected

  const close = (): void => {
    setMode(null)
    setReason('')
    setNewCorrect('')
  }

  const submit = (e: SyntheticEvent): void => {
    e.preventDefault()
    if (!reasonOk || busy) return
    if (mode === 'void') {
      void runner.runAction(session.id, 'void_question', session.version, { sq_id: question.sq_id, reason: reason.trim() }).then((ok) => {
        if (ok) close()
      })
    } else if (mode === 'rekey' && newCorrect !== '') {
      void runner
        .runAction(session.id, 'rekey', session.version, { sq_id: question.sq_id, correct_option_id: newCorrect, reason: reason.trim() })
        .then((ok) => {
          if (ok) close()
        })
    }
  }

  return (
    <section aria-label={t('corrections.label')} className={`${panelCls} flex flex-col gap-3`}>
      <h2 className={headingCls}>{t('corrections.label')}</h2>
      <div className="flex flex-wrap gap-3">
        {/* Değer tahmininde doğru değer sonradan değiştirilemez (rekey yalnız şıklı sorular). */}
        {question.type !== 'numeric' && (
        <button
          type="button"
          className={btnSecondary}
          aria-expanded={mode === 'rekey'}
          disabled={busy}
          onClick={() => {
            setMode(mode === 'rekey' ? null : 'rekey')
          }}
        >
          {t('corrections.rekey')}
        </button>
        )}
        <button
          type="button"
          className={btnDanger}
          aria-expanded={mode === 'void'}
          disabled={busy}
          onClick={() => {
            setMode(mode === 'void' ? null : 'void')
          }}
        >
          {t('corrections.void')}
        </button>
      </div>
      {mode !== null && (
        <form
          role={mode === 'void' ? 'alertdialog' : 'group'}
          aria-label={mode === 'void' ? t('corrections.void_title') : t('corrections.rekey')}
          className="flex flex-col gap-2 rounded-1 border-(length:--bw-1) border-warn p-3"
          onSubmit={submit}
        >
          {mode === 'void' && <p className="text-sm">{t('corrections.void_body')}</p>}
          {mode === 'rekey' && (
            <fieldset className="flex flex-col gap-1">
              <legend className="text-sm font-semibold">{t('corrections.rekey_new')}</legend>
              {question.options
                // Rekey doğru kümesini tek şıkka indirir; zaten tek doğru olan şık seçenek değildir.
                .filter((o) => !(o.is_correct && question.options.filter((x) => x.is_correct).length === 1))
                .map((o) => (
                  <label key={o.id} className="flex min-h-[2.75rem] cursor-pointer items-center gap-3 rounded-1 px-2 hover:bg-paper">
                    <input
                      type="radio"
                      name="rekey-option"
                      value={o.id}
                      checked={newCorrect === o.id}
                      className="size-5 accent-accent"
                      onChange={() => {
                        setNewCorrect(o.id)
                      }}
                    />
                    <span className="font-mono font-bold">{o.label}</span>
                    <span className="min-w-0 truncate text-sm"><RichText text={pickText(o.text, locales)} /></span>
                  </label>
                ))}
              <p className="text-sm text-ink-muted">{t('corrections.rekey_hint')}</p>
            </fieldset>
          )}
          <label htmlFor="correction-reason" className="text-sm font-semibold">
            {t('corrections.reason')}
          </label>
          <input
            id="correction-reason"
            className={inputCls}
            maxLength={200}
            autoComplete="off"
            value={reason}
            onChange={(e) => {
              setReason(e.target.value)
            }}
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className={mode === 'void' ? btnDanger : btnPrimary}
              disabled={busy || !reasonOk || (mode === 'rekey' && newCorrect === '')}
            >
              {mode === 'void' ? t('corrections.void_submit') : t('corrections.rekey_submit')}
            </button>
            <button type="button" className={btnSecondary} onClick={close}>
              {t('confirm.cancel')}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
