import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { isApiError } from '@/api/client'

import { errorText } from './errorText'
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
  className?: string
}

/** "Oyna" (diyalog) ya da açık oyun varsa "Devam" (yeni host oturumu ile host paneli). */
export function PlayActions({ quizId, openGameId, shortcut = false, name, className = btnPrimary }: PlayActionsProps): JSX.Element {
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

  return (
    <>
      <button
        type="button"
        data-play
        className={className}
        disabled={pending}
        {...(shortcut ? { 'aria-keyshortcuts': 'Alt+P' } : {})}
        {...(name !== undefined ? { 'aria-label': `${openGameId === null ? t('play.open') : t('play.resume')}: ${name}` } : {})}
        onClick={() => {
          if (openGameId !== null) void resume(openGameId)
          else setOpen(true)
        }}
      >
        {openGameId === null ? t('play.open') : t('play.resume')}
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
