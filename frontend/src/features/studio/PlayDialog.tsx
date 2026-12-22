import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type JSX, type KeyboardEvent, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { isApiError } from '@/api/client'

import { errorText } from './errorText'
import { OpenGameChoice } from './OpenGameChoice'
import { ReadinessList } from './ReadinessList'
import { finishGame, getReadiness, handOffToHost, openGame, studioKeys } from './studioApi'
import { btnPrimary, btnSecondary, errorCls, labelCls } from './ui'

/** Hızlı oyun (DESIGN §5.4): hazırlık sorunlarını gösterir, başarıda host paneline geçer. */
export function PlayDialog({ quizId, onClose }: { quizId: string; onClose: () => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const dialogRef = useRef<HTMLDivElement>(null)
  const requestId = useRef(crypto.randomUUID())
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<{ code: string; gameId: string | null } | null>(null)
  const submitting = useRef(false)

  const readyQ = useQuery({
    queryKey: studioKeys.readiness(quizId),
    queryFn: () => getReadiness(quizId),
    retry: false,
  })

  const canStart = readyQ.isSuccess && readyQ.data.ready && readyQ.data.problems.length === 0 && !pending

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogRef.current?.focus()
    return () => {
      opener?.focus()
    }
  }, [])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key === 'Tab') {
      const nodes = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>('button') ?? [],
      ).filter((n) => !n.hasAttribute('disabled'))
      const first = nodes[0]
      const lastNode = nodes[nodes.length - 1]
      if (first === undefined || lastNode === undefined) return
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
        e.preventDefault()
        lastNode.focus()
      } else if (!e.shiftKey && document.activeElement === lastNode) {
        e.preventDefault()
        first.focus()
      }
    }
  }

  const enter = async (gameId: string, token: string | null): Promise<void> => {
    const path = await handOffToHost(gameId, token)
    await qc.invalidateQueries({ queryKey: studioKeys.quizzes() })
    void navigate(path)
  }

  const submit = async (e?: SyntheticEvent): Promise<void> => {
    e?.preventDefault()
    if (!canStart || submitting.current) return
    submitting.current = true
    setPending(true)
    setError(null)
    try {
      const res = await openGame(quizId, { request_id: requestId.current })
      await enter(res.game.id, res.host_token)
    } catch (err) {
      if (isApiError(err)) {
        const gid = err.details?.game_id
        setError({ code: err.code, gameId: typeof gid === 'string' ? gid : null })
      } else setError({ code: 'unknown', gameId: null })
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  // Açık oyunu (oturumu dahil) bitirip yeni oyunu aynı tıklamada açar.
  const closeAndStart = async (gameId: string): Promise<void> => {
    setPending(true)
    try {
      await finishGame(gameId)
    } catch (err) {
      setError({ code: isApiError(err) ? err.code : 'unknown', gameId: null })
      setPending(false)
      return
    }
    requestId.current = crypto.randomUUID()
    setPending(false)
    await submit()
  }

  const goOpen = async (gameId: string): Promise<void> => {
    setPending(true)
    try {
      await enter(gameId, null)
    } catch (err) {
      setError({ code: isApiError(err) ? err.code : 'unknown', gameId: null })
      setPending(false)
    }
  }

  return (
    <div className="fixed inset-0 z-(--z-overlay) grid place-items-center overflow-y-auto bg-ink/40 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby={`${uid}-h`}
        className="flex max-h-full w-full max-w-lg flex-col gap-5 overflow-y-auto rounded-2 border-(length:--bw-2) border-edge bg-paper p-6 text-ink shadow-(--shadow-stamp)"
        onKeyDown={onKeyDown}
      >
        <h2 id={`${uid}-h`} className="text-xl font-extrabold">
          {t('play.title')}
        </h2>
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            void submit(e)
          }}
        >
          <section aria-labelledby={`${uid}-ready`} className="flex flex-col gap-2">
            <h3 id={`${uid}-ready`} className={labelCls}>
              {t('readiness.title')}
            </h3>
            {readyQ.isPending && <p role="status">{t('status.loading')}</p>}
            {readyQ.isError && (
              <p role="alert" className={errorCls}>
                {errorText(i18n, isApiError(readyQ.error) ? readyQ.error.code : 'unknown')}
              </p>
            )}
            {readyQ.isSuccess && <ReadinessList problems={readyQ.data.problems} warnings={readyQ.data.warnings} />}
          </section>

          <div aria-live="assertive">
            {error !== null && (
              <div role="alert" className="flex flex-col items-start gap-2">
                <p className={errorCls}>{errorText(i18n, error.code)}</p>
                {error.code === 'game_open' && error.gameId !== null && (
                  <OpenGameChoice
                    pending={pending}
                    onGo={() => {
                      if (error.gameId !== null) void goOpen(error.gameId)
                    }}
                    onCloseAndStart={() => {
                      if (error.gameId !== null) void closeAndStart(error.gameId)
                    }}
                  />
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            <button type="submit" className={btnPrimary} disabled={!canStart}>
              {pending ? t('play.starting') : t('play.start')}
            </button>
            <button type="button" className={btnSecondary} onClick={onClose}>
              {t('common.cancel')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
