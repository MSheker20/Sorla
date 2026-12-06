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

import { ApiError, isApiError, playJoin, playPin } from '@/api/client'

import { CODE_LENGTH, formatCode, normalizeCode } from './code'
import { translateError } from './errors'

export const PIN_LENGTH = 6
export const TEAM_NAME_MAX = 60

type Step = 'pin' | 'name' | 'code'

interface JoinScreenProps {
  /** `#c=` ile gelen grup kodu: katılım otomatik denenir (hazır gruplar). */
  initialCode?: string | null
  /** `#p=` ile gelen oyun PIN'i: doğrulanır ve ad adımına geçilir (açık giriş). */
  initialPin?: string | null
  /** Oturum cihazdan düşürüldü (revoked/401): açıklayıcı not gösterilir. */
  revoked?: boolean
  /** Katılım başarılı olunca (token oturuma yazıldıktan sonra). */
  onJoined?: () => void
}

function normalizePin(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, PIN_LENGTH)
}

/**
 * Katılım ekranı (DESIGN §5.3 "Katılım"): açık girişte PIN → grup adı, hazır gruplarda grup kodu.
 * Başarıda token oturuma yazılır; üst bileşen oturumu izler.
 */
export function JoinScreen({ initialCode = null, initialPin = null, revoked = false, onJoined }: JoinScreenProps): JSX.Element {
  const { t, i18n } = useTranslation(['play', 'errors'])
  const startCode = normalizeCode(initialCode ?? '')
  const startPin = normalizePin(initialPin ?? '')
  const [step, setStep] = useState<Step>(startCode !== '' ? 'code' : 'pin')
  const [code, setCode] = useState(startCode)
  const [pin, setPin] = useState(startPin)
  const [pinOk, setPinOk] = useState<{ pin: string; title: string } | null>(null)
  const [teamName, setTeamName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ code: string; retryAfter: number | null } | null>(null)
  const inFlight = useRef(false)
  const autoTried = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // Adım değişince odak yeni alana gider (ekran okuyucu ve klavye için).
  useEffect(() => {
    inputRef.current?.focus()
  }, [step])

  const run = useCallback(
    async (fn: () => Promise<void>, onFail?: (code: string) => void): Promise<void> => {
      if (inFlight.current) return
      inFlight.current = true
      setBusy(true)
      setError(null)
      try {
        await fn()
      } catch (err) {
        const failCode = isApiError(err) ? err.code : 'unknown'
        setError({ code: failCode, retryAfter: err instanceof ApiError ? err.retryAfterSec : null })
        onFail?.(failCode)
        setBusy(false)
      } finally {
        inFlight.current = false
      }
    },
    [],
  )

  const joinWithCode = useCallback(
    (value: string): Promise<void> =>
      run(async () => {
        await playJoin({ code: value })
        onJoined?.()
      }),
    [run, onJoined],
  )

  const checkPin = useCallback(
    (value: string): Promise<void> =>
      run(async () => {
        const res = await playPin(value)
        setPinOk({ pin: value, title: typeof res.title === 'string' ? res.title : res.title.text })
        setStep('name')
        setBusy(false)
      }),
    [run],
  )

  useEffect(() => {
    if (autoTried.current) return
    if (startCode.length === CODE_LENGTH) {
      autoTried.current = true
      queueMicrotask(() => {
        void joinWithCode(startCode)
      })
    } else if (startPin.length === PIN_LENGTH) {
      autoTried.current = true
      queueMicrotask(() => {
        void checkPin(startPin)
      })
    }
  }, [startCode, startPin, joinWithCode, checkPin])

  function onSubmit(e: SyntheticEvent<HTMLFormElement>): void {
    e.preventDefault()
    if (step === 'code' && code.length === CODE_LENGTH) void joinWithCode(code)
    else if (step === 'pin' && pin.length === PIN_LENGTH) void checkPin(pin)
    else if (step === 'name' && pinOk !== null && teamName.trim() !== '') {
      void run(
        async () => {
          await playJoin({ pin: pinOk.pin, teamName: teamName.trim() })
          onJoined?.()
        },
        // PIN artık geçersiz (oyun bitti/PIN değişti): PIN adımına dön.
        (c) => {
          if (c === 'invalid_pin' || c === 'game_not_joinable') setStep('pin')
        },
      )
    }
  }

  function switchStep(next: Step): void {
    setError(null)
    setStep(next)
  }

  const heading =
    step === 'code' ? t('play:join.heading') : step === 'pin' ? t('play:join.pin_heading') : t('play:join.name_heading')
  const submitDisabled =
    busy ||
    (step === 'code' && code.length !== CODE_LENGTH) ||
    (step === 'pin' && pin.length !== PIN_LENGTH) ||
    (step === 'name' && teamName.trim() === '')
  const submitLabel = busy
    ? t('play:join.submitting')
    : step === 'pin'
      ? t('play:join.pin_submit')
      : t('play:join.submit')
  const hint = step === 'code' ? t('play:join.hint') : step === 'pin' ? t('play:join.pin_hint') : t('play:join.name_hint')
  const label = step === 'code' ? t('play:join.label') : step === 'pin' ? t('play:join.pin_label') : t('play:join.name_label')

  function onChange(e: ChangeEvent<HTMLInputElement>): void {
    const v = e.target.value
    if (step === 'code') setCode(normalizeCode(v))
    else if (step === 'pin') setPin(normalizePin(v))
    else setTeamName(v)
    if (error !== null) setError(null)
  }

  const monoInput = step !== 'name'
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
        <label htmlFor="play-input" className="text-lg font-bold">
          {heading}
        </label>
        {step === 'name' && pinOk !== null && (
          <p className="text-ink-muted">{t('play:join.name_title', { title: pinOk.title })}</p>
        )}
        <input
          key={step}
          ref={inputRef}
          id="play-input"
          name={step}
          type="text"
          inputMode={step === 'pin' ? 'numeric' : step === 'code' ? 'text' : 'text'}
          autoCapitalize={step === 'code' ? 'characters' : 'sentences'}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={step === 'code' ? 'ABCD-EFGH' : step === 'pin' ? '000000' : undefined}
          maxLength={step === 'name' ? TEAM_NAME_MAX : undefined}
          aria-label={label}
          aria-describedby="play-input-hint"
          aria-invalid={error !== null}
          value={step === 'code' ? formatCode(code) : step === 'pin' ? pin : teamName}
          onChange={onChange}
          disabled={busy}
          className={`min-h-[4.5rem] w-full rounded-2 border-ink bg-paper px-4 text-center text-3xl font-bold text-ink shadow-(--shadow-press) ${
            monoInput ? 'font-mono tracking-widest' : ''
          }`}
          style={{ borderWidth: 'var(--bw-3)' }}
        />
        <p id="play-input-hint" className="text-sm text-ink-muted">
          {hint}
        </p>
        {error !== null && (
          <div role="alert" className="border-bad bg-paper-2 p-3" style={{ borderWidth: 'var(--bw-2)' }}>
            <p className="font-bold">{translateError(i18n, error.code)}</p>
            {error.code === 'invalid_code' && <p>{t('play:join.invalid_hint')}</p>}
            {error.retryAfter !== null && <p>{t('play:join.retry_after', { count: error.retryAfter })}</p>}
          </div>
        )}
        <button
          type="submit"
          disabled={submitDisabled}
          className="min-h-[3.5rem] rounded-2 border-ink bg-accent px-4 text-lg font-bold text-on-accent shadow-(--shadow-stamp) active:enabled:translate-x-0.5 active:enabled:translate-y-0.5 active:enabled:shadow-(--shadow-press) disabled:opacity-50 disabled:shadow-none"
          style={{ borderWidth: 'var(--bw-3)' }}
        >
          {submitLabel}
        </button>
        {step !== 'name' && (
          <button
            type="button"
            onClick={() => {
              switchStep(step === 'pin' ? 'code' : 'pin')
            }}
            className="min-h-11 text-sm font-bold underline"
          >
            {step === 'pin' ? t('play:join.use_code') : t('play:join.use_pin')}
          </button>
        )}
      </form>
    </main>
  )
}
