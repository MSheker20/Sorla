import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError, playLeave } from '@/api/client'
import { getSession } from '@/api/session'
import type { PlayState } from '@/api/types'
import { Dialog } from '@/components/Dialog'
import { errorText } from '@/lib/errorText'

const btnCls = 'min-h-[3.5rem] rounded-2 border-(length:--bw-2) px-4 text-lg font-bold disabled:opacity-50'

/** Oyun sürerken çıkış: açık girişte grup sıralamadan düşer, telefon aynı PIN'le ad adımına döner; hazır grupta puan durur. */
export function ExitButton({ state }: { state: PlayState }): JSX.Element {
  const { t, i18n } = useTranslation(['play', 'errors'])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lobby = state.session === null || state.session.status === 'lobby'
  const body = state.game?.join_mode !== 'open' ? 'teams' : state.game.join_closed === true ? 'closed' : lobby ? 'lobby' : 'open'

  async function leave(): Promise<void> {
    const pin = getSession('play')?.pin
    setBusy(true)
    setError(null)
    try {
      await playLeave()
      // PlayPage `#p=` değişimini dinler: PIN yeniden yazılmadan yeni ad sorulur.
      if (pin !== undefined) window.location.hash = `p=${pin}`
    } catch (err) {
      setError(isApiError(err) ? err.code : 'unknown')
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        className="min-h-11 px-3 text-sm font-semibold text-ink-muted underline underline-offset-4"
        onClick={() => {
          setError(null)
          setOpen(true)
        }}
      >
        {t('play:exit.open')}
      </button>
      {open && (
        <Dialog
          title={t('play:exit.title')}
          className="max-w-md"
          onClose={() => {
            if (!busy) setOpen(false)
          }}
        >
          <p>{t(`play:exit.body_${body}`, { name: state.team.name.text })}</p>
          {error !== null && (
            <p role="alert" className="font-bold text-bad">
              {errorText(i18n, error)}
            </p>
          )}
          <button
            type="button"
            data-autofocus
            className={`${btnCls} border-ink bg-paper text-ink`}
            disabled={busy}
            onClick={() => {
              setOpen(false)
            }}
          >
            {t('play:exit.cancel')}
          </button>
          <button type="button" className={`${btnCls} border-bad bg-bad text-on-status`} disabled={busy} onClick={() => void leave()}>
            {t('play:exit.confirm')}
          </button>
        </Dialog>
      )}
    </>
  )
}
