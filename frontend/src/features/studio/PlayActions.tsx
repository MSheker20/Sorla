import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { isApiError } from '@/api/client'
import { Icon } from '@/components/Icon'
import { optionTypes } from '@/lib/keyboard'

import { errorText } from './errorText'
import { RoundPlay } from './LibraryCard'
import { PlayDialog } from './PlayDialog'
import { handOffToHost } from './studioApi'
import { btnPrimary, errorCls } from './ui'

interface PlayActionsProps {
  quizId: string
  /** Doluysa quiz'in açık oyunu vardır: birincil düğme "Devam" (host paneline) olur. */
  openGameId: string | null
  /** Alt+P ile diyaloğu açar (yalnız editör/quiz sayfasında). */
  shortcut?: boolean
  /** Erişilebilir ad için quiz adı (kart listesinde birden çok düğme vardır). */
  name?: string
  /** `round`: kart kapağının köşesindeki yuvarlak düğme (`RoundPlay`). */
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
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyP' && !optionTypes(e)) {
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
  const act = (): void => {
    if (openGameId !== null) void resume(openGameId)
    else setOpen(true)
  }
  return (
    <>
      {look === 'round' ? (
        <RoundPlay openGameId={openGameId} label={label} name={name ?? ''} disabled={pending} onClick={act} />
      ) : (
        <button
          type="button"
          data-play
          className={btnPrimary}
          disabled={pending}
          {...(shortcut ? { 'aria-keyshortcuts': 'Alt+P' } : {})}
          {...(name !== undefined ? { 'aria-label': `${label}: ${name}` } : {})}
          onClick={act}
        >
          <Icon name={openGameId === null ? 'player-play' : 'player-track-next'} className="size-4.5" />
          {label}
        </button>
      )}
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
