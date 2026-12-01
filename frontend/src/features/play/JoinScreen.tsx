import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type JSX,
  type SyntheticEvent,
} from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError, playJoin } from '@/api/client'

import { CODE_LENGTH, formatCode, normalizeCode } from './code'
import { translateError } from './errors'

interface JoinScreenProps {
  /** `#c=` ile gelen kod: alan dolu gelir ve katılım otomatik denenir. */
  initialCode?: string | null
  /** Oturum cihazdan düşürüldü (revoked/401): açıklayıcı not gösterilir. */
  revoked?: boolean
  /** Katılım başarılı olunca (token oturuma yazıldıktan sonra). */
  onJoined?: () => void
}

/** Grup kodu giriş formu (DESIGN §5.3 "Katılım"). Başarıda token oturuma yazılır; üst bileşen oturumu izler. */
export function JoinScreen({ initialCode = null, revoked = false, onJoined }: JoinScreenProps): JSX.Element {
  const { t, i18n } = useTranslation(['play', 'errors'])
  const [code, setCode] = useState(() => normalizeCode(initialCode ?? ''))
  const [busy, setBusy] = useState(false)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const inFlight = useRef(false)
  const autoTried = useRef(false)

  const join = useCallback(
    async (value: string): Promise<void> => {
      if (inFlight.current) return
      inFlight.current = true
      setBusy(true)
      setErrorCode(null)
      try {
        await playJoin(value)
        onJoined?.()
      } catch (err) {
        setErrorCode(isApiError(err) ? err.code : 'unknown')
        setBusy(false)
      } finally {
        inFlight.current = false
      }
    },
    [onJoined],
  )

  useEffect(() => {
    if (autoTried.current) return
    const initial = normalizeCode(initialCode ?? '')
    if (initial.length !== CODE_LENGTH) return
    autoTried.current = true
    queueMicrotask(() => {
      void join(initial)
    })
  }, [initialCode, join])

  function onChange(e: ChangeEvent<HTMLInputElement>): void {
    setCode(normalizeCode(e.target.value))
    if (errorCode !== null) setErrorCode(null)
  }

  function onSubmit(e: SyntheticEvent<HTMLFormElement>): void {
    e.preventDefault()
    if (code.length === CODE_LENGTH) void join(code)
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[37.5rem] flex-col justify-center gap-5 bg-paper px-4 py-6 text-ink">
      <h1 className="text-2xl font-extrabold">{t('play:title')}</h1>
      {revoked && (
        <div role="status" className="border-warn bg-paper-2 p-3" style={{ borderWidth: 'var(--bw-2)' }}>
          <p className="font-bold">{t('play:revoked.title')}</p>
          <p>{t('play:revoked.body')}</p>
        </div>
      )}
      <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
        <label htmlFor="play-code" className="text-lg font-bold">
          {t('play:join.heading')}
        </label>
        <input
          id="play-code"
          name="code"
          type="text"
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="ABCD-EFGH"
          aria-label={t('play:join.label')}
          aria-describedby="play-code-hint"
          aria-invalid={errorCode !== null}
          value={formatCode(code)}
          onChange={onChange}
          disabled={busy}
          className="min-h-[4.5rem] w-full rounded-2 border-ink bg-paper px-4 text-center font-mono text-3xl font-bold tracking-widest text-ink"
          style={{ borderWidth: 'var(--bw-2)' }}
        />
        <p id="play-code-hint" className="text-sm text-ink-muted">
          {t('play:join.hint')}
        </p>
        {errorCode !== null && (
          <div role="alert" className="border-bad bg-paper-2 p-3" style={{ borderWidth: 'var(--bw-2)' }}>
            <p className="font-bold">{translateError(i18n, errorCode)}</p>
            {errorCode === 'invalid_code' && <p>{t('play:join.invalid_hint')}</p>}
          </div>
        )}
        <button
          type="submit"
          disabled={busy || code.length !== CODE_LENGTH}
          className="min-h-[3.5rem] rounded-2 bg-accent px-4 text-lg font-bold text-on-accent disabled:opacity-50"
        >
          {busy ? t('play:join.submitting') : t('play:join.submit')}
        </button>
      </form>
    </main>
  )
}
