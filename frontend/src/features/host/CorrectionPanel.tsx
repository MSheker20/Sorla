import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostQuestion, HostSession } from '@/api/types'

import { ConfirmDialog } from './ConfirmDialog'
import { pickText, shortOptionLabel } from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { btnDanger, sectionHeadCls, toggleCls } from './ui'

interface CorrectionPanelProps {
  session: HostSession
  question: HostQuestion
  locales: readonly string[]
  runner: HostRunner
  connected: boolean
  notify: (text: string) => void
}

/** Açılmış soru için doğru şık düzeltme (`rekey`, geri alınabilir) ve iptal (`void_question`, onaylı). */
export function CorrectionPanel({ session, question, locales, runner, connected, notify }: CorrectionPanelProps): JSX.Element {
  const { t } = useTranslation('host')
  const [voiding, setVoiding] = useState(false)
  const busy = runner.pending !== null || !connected
  const correct = question.options.filter((o) => o.is_correct)

  const run = (action: 'rekey' | 'void_question', params: Record<string, unknown>, done: string): void => {
    void runner.runAction(session.id, action, session.version, { sq_id: question.sq_id, ...params }).then((ok) => {
      if (ok) notify(done)
    })
  }

  return (
    <section aria-label={t('corrections.label')} className="flex flex-col gap-3">
      <h3 className={sectionHeadCls}>{t('corrections.label')}</h3>
      {/* Değer tahmininde doğru değer sonradan değiştirilemez (rekey yalnız şıklı sorular). */}
      {question.type !== 'numeric' && (
        <>
          <div role="group" aria-label={t('corrections.rekey')} className="flex gap-2">
            {question.options.map((o) => (
              <button
                key={o.id}
                type="button"
                className={`${toggleCls} flex-1 aria-pressed:border-ok aria-pressed:bg-ok aria-pressed:text-on-status`}
                aria-label={t('corrections.rekey_to', { option: o.label, text: pickText(o.text, locales) })}
                aria-pressed={o.is_correct}
                // Rekey doğru kümesini tek şıkka indirir; zaten tek doğru olan şık seçenek değildir.
                disabled={busy || (o.is_correct && correct.length === 1)}
                onClick={() => {
                  run('rekey', { correct_option_id: o.id, reason: t('corrections.rekey_reason') }, t('corrections.rekey_done'))
                }}
              >
                {shortOptionLabel(question.type, o, locales)}
              </button>
            ))}
          </div>
          <p className="text-sm text-ink-muted">{t('corrections.rekey_hint')}</p>
        </>
      )}
      <button
        type="button"
        className={btnDanger}
        disabled={busy}
        onClick={() => {
          setVoiding(true)
        }}
      >
        {t('corrections.void')}
      </button>
      {voiding && (
        <ConfirmDialog
          title={t('corrections.void_title')}
          body={t('corrections.void_body')}
          yes={t('corrections.void')}
          onClose={() => {
            setVoiding(false)
          }}
          onYes={() => {
            setVoiding(false)
            run('void_question', { reason: t('corrections.void_reason') }, t('corrections.void_done'))
          }}
        />
      )}
    </section>
  )
}
