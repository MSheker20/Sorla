import { useState, type SyntheticEvent, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'

import type { HostRunner } from './useHostRunner'
import { btnDanger, inputCls } from './ui'

const CONFIRM_WORD = 'ABORT'

/** Oturumu iptal etme: kullanıcı `ABORT` yazmadan düğme açılmaz (gövde `confirm: "ABORT"`). */
export function AbortConfirm({ state, runner, connected }: { state: HostState; runner: HostRunner; connected: boolean }): JSX.Element | null {
  const { t } = useTranslation('host')
  const [text, setText] = useState('')
  const session = state.session
  if (session === null) return null
  const ok = text === CONFIRM_WORD

  const submit = (e: SyntheticEvent): void => {
    e.preventDefault()
    if (!ok) return
    void runner.runAction(session.id, 'abort', session.version, { confirm: CONFIRM_WORD })
  }

  return (
    <details className="rounded-1 border-(length:--bw-1) border-line p-3">
      <summary className="min-h-[2.75rem] cursor-pointer py-2 text-sm font-semibold">{t('abort.summary')}</summary>
      <form className="mt-3 flex flex-col gap-3" onSubmit={submit}>
        <label htmlFor="abort-confirm" className="text-sm">
          {t('abort.prompt', { word: CONFIRM_WORD })}
        </label>
        <input
          id="abort-confirm"
          className={`${inputCls} font-mono`}
          autoComplete="off"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
          }}
        />
        <button type="submit" className={btnDanger} disabled={!ok || !connected || runner.pending !== null}>
          {t('abort.submit')}
        </button>
      </form>
    </details>
  )
}
