import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { isApiError } from '@/api/client'
import type { Quiz } from '@/api/types'

import { DownloadButton } from './DownloadButton'
import { errorText } from './errorText'
import { QuizAutosaveForm } from './QuizAutosaveForm'
import { QuizFrame } from './QuizFrame'
import { SharingPanel } from './SharingPanel'
import { deleteQuiz, downloadBackup, patchQuiz, studioKeys } from './studioApi'
import { confirmTitleOf, toPayload, valuesFromQuiz } from './studioLogic'
import { btnDanger, errorCls, headingCls, helpCls, inputCls, labelCls, panelCls } from './ui'

/** Rota: /studio/quizzes/:quizId/settings — ayarlar (kendiliğinden kaydedilir), dışa aktarma ve `confirm_title` ile silme. */
export default function QuizSettingsPage(): JSX.Element {
  return <QuizFrame>{(q) => <SettingsView quiz={q} />}</QuizFrame>
}

function SettingsView({ quiz: q }: { quiz: Quiz }): JSX.Element {
  const { t } = useTranslation('studio')
  const qc = useQueryClient()
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="settings-heading" className={`${panelCls} flex flex-col gap-4`}>
        <h2 id="settings-heading" className={headingCls}>
          {t('detail.settings')}
        </h2>
        <p className={helpCls}>{t('detail.autosave')}</p>
        {q.missing_default_count > 0 && (
          <p role="status" className="text-sm font-semibold text-warn">
            {t('detail.missing_default', { count: q.missing_default_count })}
          </p>
        )}
        <QuizAutosaveForm
          key={q.id}
          initial={valuesFromQuiz(q)}
          onSave={async (values) => {
            const res = await patchQuiz(q.id, toPayload(values))
            qc.setQueryData(studioKeys.quiz(q.id), res)
            await Promise.all([qc.invalidateQueries({ queryKey: ['studio', 'quizzes', 'readiness', q.id] }), qc.invalidateQueries({ queryKey: ['studio', 'quizzes', 'list'] })])
          }}
        />
      </section>
      <SharingPanel quiz={q} />
      <section aria-labelledby="backup-heading" className={`${panelCls} flex flex-col gap-3`}>
        <h2 id="backup-heading" className={headingCls}>
          {t('settings.backup')}
        </h2>
        <p className={helpCls}>{t('settings.backup_help')}</p>
        <div>
          <DownloadButton label={t('settings.backup_download')} action={() => downloadBackup(q.id)} />
        </div>
      </section>
      <DeleteQuiz quiz={q} />
    </div>
  )
}

function DeleteQuiz({ quiz: q }: { quiz: Quiz }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const expected = confirmTitleOf(q)
  // Sunucu karşılaştırması kırpılmış tam eşleşmedir; istemci aynısını yapar.
  const ok = expected !== '' && text.trim() === expected && q.open_game_id === null

  const onDelete = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (!ok || busy.current) return
    busy.current = true
    setPending(true)
    setError(null)
    try {
      await deleteQuiz(q.id, text.trim())
      qc.removeQueries({ queryKey: studioKeys.quiz(q.id) })
      await qc.invalidateQueries({ queryKey: studioKeys.quizzes() })
      void navigate('/studio/quizzes', { replace: true })
    } catch (err) {
      setError(isApiError(err) ? err.code : 'unknown')
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return (
    <section aria-labelledby="danger-heading" className="flex flex-col gap-3 rounded-2 border-(length:--bw-1) border-bad p-5">
      <h2 id="danger-heading" className={`${headingCls} text-bad`}>
        {t('danger.delete_title')}
      </h2>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          void onDelete(e)
        }}
      >
        <p className="text-sm font-semibold text-bad">{t('danger.delete_warning')}</p>
        {q.open_game_id !== null && <p className={helpCls}>{t('danger.delete_open_game')}</p>}
        <label htmlFor="delete-confirm" className={labelCls}>
          {t('danger.delete_label', { title: expected })}
        </label>
        <input
          id="delete-confirm"
          className={inputCls}
          autoComplete="off"
          value={text}
          disabled={q.open_game_id !== null}
          onChange={(e) => {
            setText(e.target.value)
          }}
        />
        <div aria-live="assertive">
          {error !== null && (
            <p role="alert" className={errorCls}>
              {errorText(i18n, error)}
            </p>
          )}
        </div>
        <div>
          <button type="submit" className={btnDanger} disabled={!ok || pending}>
            {t('danger.delete_submit')}
          </button>
        </div>
      </form>
    </section>
  )
}
