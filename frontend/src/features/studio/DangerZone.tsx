import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { isApiError } from '@/api/client'
import type { Competition } from '@/api/types'

import { errorText } from './errorText'
import { abortSession, deleteCompetition, studioKeys } from './studioApi'
import { confirmTitleOf } from './studioLogic'
import { btnDanger, errorCls, headingCls, helpCls, inputCls, labelCls } from './ui'

const ABORT_WORD = 'ABORT'

/** Açık oturumu iptal (ABORT yazdırarak) ve kalıcı silme (`confirm_title` yazdırarak). */
export function DangerZone({ competition: c }: { competition: Competition }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [abortText, setAbortText] = useState('')
  const [delText, setDelText] = useState('')
  const [abortError, setAbortError] = useState<string | null>(null)
  const [abortDone, setAbortDone] = useState(false)
  const [delError, setDelError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)

  const live = c.status === 'live'
  const expected = confirmTitleOf(c)
  // Sunucu karşılaştırması kırpılmış tam eşleşmedir; istemci aynısını yapar.
  const deleteOk = expected !== '' && delText.trim() === expected && !live

  const onAbort = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (abortText !== ABORT_WORD || busy.current) return
    busy.current = true
    setPending(true)
    setAbortError(null)
    setAbortDone(false)
    try {
      await abortSession(c.id)
      setAbortDone(true)
      setAbortText('')
      await queryClient.invalidateQueries({ queryKey: studioKeys.competition(c.id) })
    } catch (err) {
      setAbortError(isApiError(err) ? err.code : 'unknown')
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  const onDelete = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (!deleteOk || busy.current) return
    busy.current = true
    setPending(true)
    setDelError(null)
    try {
      await deleteCompetition(c.id, delText.trim())
      queryClient.removeQueries({ queryKey: studioKeys.competition(c.id) })
      await queryClient.invalidateQueries({ queryKey: studioKeys.competitionLists() })
      void navigate('/studio/competitions', { replace: true })
    } catch (err) {
      setDelError(isApiError(err) ? err.code : 'unknown')
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return (
    <section aria-labelledby="danger-heading" className="flex max-w-2xl flex-col gap-5 rounded-2 border-(length:--bw-1) border-bad p-5">
      <h2 id="danger-heading" className={`${headingCls} text-bad`}>
        {t('danger.title')}
      </h2>

      {live && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            void onAbort(e)
          }}
        >
          <h3 className="text-sm font-bold">{t('danger.abort_title')}</h3>
          <p className={helpCls}>{t('danger.abort_help')}</p>
          <label htmlFor="abort-confirm" className={labelCls}>
            {t('danger.abort_label', { word: ABORT_WORD })}
          </label>
          <input
            id="abort-confirm"
            className={`${inputCls} max-w-xs font-mono`}
            autoComplete="off"
            value={abortText}
            onChange={(e) => {
              setAbortText(e.target.value)
            }}
          />
          <div aria-live="assertive">
            {abortError !== null && (
              <p role="alert" className={errorCls}>
                {errorText(i18n, abortError)}
              </p>
            )}
            {abortDone && (
              <p role="status" className="text-sm font-semibold text-ok">
                {t('danger.abort_done')}
              </p>
            )}
          </div>
          <div>
            <button type="submit" className={btnDanger} disabled={abortText !== ABORT_WORD || pending}>
              {t('danger.abort_submit')}
            </button>
          </div>
        </form>
      )}

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          void onDelete(e)
        }}
      >
        <h3 className="text-sm font-bold">{t('danger.delete_title')}</h3>
        <p className="text-sm font-semibold text-bad">{t('danger.delete_warning')}</p>
        {live && <p className={helpCls}>{t('danger.delete_live')}</p>}
        <label htmlFor="delete-confirm" className={labelCls}>
          {t('danger.delete_label', { title: expected })}
        </label>
        <input
          id="delete-confirm"
          className={inputCls}
          autoComplete="off"
          value={delText}
          disabled={live}
          onChange={(e) => {
            setDelText(e.target.value)
          }}
        />
        <div aria-live="assertive">
          {delError !== null && (
            <p role="alert" className={errorCls}>
              {errorText(i18n, delError)}
            </p>
          )}
        </div>
        <div>
          <button type="submit" className={btnDanger} disabled={!deleteOk || pending}>
            {t('danger.delete_submit')}
          </button>
        </div>
      </form>
    </section>
  )
}
