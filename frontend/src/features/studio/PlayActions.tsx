import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { isApiError } from '@/api/client'
import { Icon } from '@/components/Icon'

import { errorText } from './errorText'
import { PlayDialog } from './PlayDialog'
import { handOffToHost } from './studioApi'
import { btnPrimary, errorCls } from './ui'

const ROUND =
  'absolute right-3 z-10 inline-flex h-13 -translate-y-1/2 items-center overflow-hidden rounded-pill font-bold shadow-[0_0_0_4px_var(--c-paper),0_8px_20px_#00000040] transition-[scale] duration-(--dur-fast) hover:scale-105 active:scale-95'

interface PlayActionsProps {
  quizId: string
  /** Doluysa quiz'in açık oyunu vardır: birincil düğme "Devam" (host paneline) olur. */
  openGameId: string | null
  /** Alt+P ile diyaloğu açar (yalnız editör/quiz sayfasında). */
  shortcut?: boolean
  /** Erişilebilir ad için quiz adı (kart listesinde birden çok düğme vardır). */
  name?: string
  /** `round`: kart kapağının köşesindeki yuvarlak düğme; yazısı üzerine gelince (dokunmatikte hep) açılır. */
  look?: 'button' | 'round'
  resumeLabel?: string
}

/** "Oyna" (diyalog) ya da açık oyun varsa "Devam" (yeni host oturumu ile host paneli). */
export function PlayActions({ quizId, openGameId, shortcut = false, name, look = 'button', resumeLabel }: PlayActionsProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)

  useEffect(() => {
    if (!shortcut) return undefined
    const onKey = (e: KeyboardEvent): void => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyP') {
        e.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [shortcut])

  const resume = async (gameId: string): Promise<void> => {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError(null)
    try {
      void navigate(await handOffToHost(gameId, null))
    } catch (err) {
      setError(isApiError(err) ? err.code : 'unknown')
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  const label = openGameId === null ? t('play.open') : (resumeLabel ?? t('play.resume'))
  const icon = openGameId === null ? 'player-play' : 'player-track-next'
  return (
    <>
      <button
        type="button"
        data-play
        className={look === 'button' ? btnPrimary : `${ROUND} ${openGameId === null ? 'bg-accent text-on-accent' : 'bg-ink text-paper'}`}
        disabled={pending}
        {...(shortcut ? { 'aria-keyshortcuts': 'Alt+P' } : {})}
        {...(name !== undefined ? { 'aria-label': `${label}: ${name}` } : {})}
        onClick={() => {
          if (openGameId !== null) void resume(openGameId)
          else setOpen(true)
        }}
      >
        {look === 'button' ? (
          <>
            <Icon name={icon} className="size-4.5" />
            {label}
          </>
        ) : (
          <>
            <span className="grid w-13 place-items-center">
              <Icon name={icon} className="size-6" />
            </span>
            <span className="max-w-0 whitespace-nowrap opacity-0 transition-[max-width,opacity,padding] duration-(--dur-base) group-hover:max-w-24 group-hover:pr-5 group-hover:opacity-100 in-focus-visible:max-w-24 in-focus-visible:pr-5 in-focus-visible:opacity-100 [@media(hover:none)]:max-w-24 [@media(hover:none)]:pr-5 [@media(hover:none)]:opacity-100">
              {label}
            </span>
          </>
        )}
      </button>
      {error !== null && (
        <p role="alert" className={errorCls}>
          {errorText(i18n, error)}
        </p>
      )}
      {open && (
        <PlayDialog
          quizId={quizId}
          onClose={() => {
            setOpen(false)
          }}
        />
      )}
    </>
  )
}
