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

import { ApiError, isApiError, playClaimRejoin, playJoin, playPin, playRejoin } from '@/api/client'
import { useScreenChrome } from '@/hooks/useScreenChrome'

import { CODE_LENGTH, formatCode, normalizeCode } from './code'
import { errorText } from '@/lib/errorText'

export const PIN_LENGTH = 6
/** Sunucu sınırı (CleanTeamName): 1–24 karakter (rune). */
export const TEAM_NAME_MAX = 24

/** entry: tek alan (6 rakam = PIN, 8 karakter = grup kodu; DESIGN §5.3). name: PIN sonrası grup adı. */
type Step = 'entry' | 'name'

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

/** Host onayı beklenirken sorma aralığı. */
export const REJOIN_POLL_MS = 2_000

const isPin = (v: string): boolean => v.length === PIN_LENGTH && /^\d+$/.test(v)

/**
 * Katılım ekranı (DESIGN §5.3 "Katılım"): tek alan; 6 rakam PIN → grup adı (açık giriş), 8 karakter grup kodu (hazır gruplar).
 * Uygulama görünümündedir; oyunun teması ilk soruyla gelir. Başarıda token oturuma yazılır; üst bileşen oturumu izler.
 */
export function JoinScreen({ initialCode = null, initialPin = null, revoked = false, onJoined }: JoinScreenProps): JSX.Element {
  const { t, i18n } = useTranslation(['play', 'errors'])
  const startCode = normalizeCode(initialCode ?? '')
  const startPin = normalizePin(initialPin ?? '')
  const [step, setStep] = useState<Step>('entry')
  const [entry, setEntry] = useState(startCode !== '' ? startCode : startPin)
  const [pinOk, setPinOk] = useState<{ pin: string; title: string | null } | null>(null)
  // Katılım kapalıyken ad adımı yalnız var olan gruba dönmek içindir.
  const [returning, setReturning] = useState(false)
  const [waiting, setWaiting] = useState<string | null>(null)
  const [teamName, setTeamName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ code: string; retryAfter: number | null } | null>(null)
  const inFlight = useRef(false)
  const autoTried = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)
  useScreenChrome('home', 'system')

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
        setReturning(false)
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

  const askRejoin = (pin: string): void => {
    void run(async () => {
      setWaiting(await playRejoin(pin, teamName.trim()))
      setBusy(false)
    })
  }

  // Host kararı sorulur; ağ hatası beklemeyi bitirmez, yalnız sunucunun ret yanıtı bitirir.
  const rejoinPin = pinOk?.pin
  useEffect(() => {
    if (waiting === null || rejoinPin === undefined) return undefined
    const ctl = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    const ask = async (): Promise<void> => {
      try {
        if (await playClaimRejoin(waiting, rejoinPin, ctl.signal)) {
          onJoined?.()
          return
        }
      } catch (err) {
        if (ctl.signal.aborted) return
        if (isApiError(err) && err.status >= 400 && err.status < 500 && err.status !== 429) {
          setWaiting(null)
          setError({ code: err.code, retryAfter: null })
          return
        }
      }
      timer = setTimeout(() => void ask(), REJOIN_POLL_MS)
    }
    timer = setTimeout(() => void ask(), REJOIN_POLL_MS)
    return () => {
      ctl.abort()
      clearTimeout(timer)
    }
  }, [waiting, rejoinPin, onJoined])

  function onSubmit(e: SyntheticEvent<HTMLFormElement>): void {
    e.preventDefault()
    if (step === 'entry' && isPin(entry)) void checkPin(entry)
    else if (step === 'entry' && entry.length === CODE_LENGTH) void joinWithCode(entry)
    else if (step === 'name' && pinOk !== null && teamName.trim() !== '' && returning) askRejoin(pinOk.pin)
    else if (step === 'name' && pinOk !== null && teamName.trim() !== '') {
      void run(
        async () => {
          await playJoin({ pin: pinOk.pin, teamName: teamName.trim() })
          onJoined?.()
        },
        // PIN artık geçersiz (oyun bitti/PIN değişti): giriş alanına dön.
        (c) => {
          if (c === 'invalid_pin' || c === 'game_not_joinable' || c === 'join_closed') setStep('entry')
        },
      )
    }
  }

  const entryIsPin = isPin(entry)
  const heading = step === 'entry' ? t('play:join.entry_heading') : t(returning ? 'play:rejoin.heading' : 'play:join.name_heading')
  const submitDisabled =
    busy ||
    (step === 'entry' && !entryIsPin && entry.length !== CODE_LENGTH) ||
    (step === 'name' && teamName.trim() === '')
  const submitLabel = busy
    ? t('play:join.submitting')
    : step === 'entry' && entryIsPin
      ? t('play:join.pin_submit')
      : t(returning ? 'play:rejoin.ask' : 'play:join.submit')
  const hint = step === 'entry' ? t('play:join.entry_hint') : t(returning ? 'play:rejoin.hint' : 'play:join.name_hint')
  const label = step === 'entry' ? t('play:join.entry_label') : t('play:join.name_label')
  const nameLength = Array.from(teamName).length

  function onChange(e: ChangeEvent<HTMLInputElement>): void {
    const v = e.target.value
    if (step === 'entry') setEntry(normalizeCode(v))
    // Sınır karakter (rune) sayısıyla uygulanır; maxLength UTF-16 birimi sayardı.
    else setTeamName(Array.from(v).slice(0, TEAM_NAME_MAX).join(''))
    if (error !== null) setError(null)
  }

  const monoInput = step === 'entry'
  if (waiting !== null) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-[37.5rem] flex-col justify-center gap-5 bg-paper px-4 py-6 text-ink">
        <h1 className="text-2xl font-extrabold">{teamName.trim()}</h1>
        <div role="status">
          <p className="text-lg font-bold">{t('play:rejoin.waiting')}</p>
          <p className="text-ink-muted">{t('play:rejoin.waiting_hint')}</p>
        </div>
        <button
          type="button"
          className="min-h-[3.5rem] rounded-2 border-(length:--bw-2) border-ink bg-paper px-4 text-lg font-bold text-ink"
          onClick={() => {
            setWaiting(null)
          }}
        >
          {t('play:rejoin.cancel')}
        </button>
      </main>
    )
  }
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[37.5rem] flex-col justify-center overflow-x-clip gap-5 bg-paper px-4 py-6 text-ink">
      <h1 className="text-2xl font-extrabold">{t('play:title')}</h1>
      {revoked && (
        <div role="status" className="rounded-1 border-(length:--bw-2) border-warn bg-paper-2 p-3">
          <p className="font-bold">{t('play:revoked.title')}</p>
          <p>{t('play:revoked.body')}</p>
        </div>
      )}
      <form onSubmit={onSubmit} className={`flex flex-col gap-3 ${step === 'name' ? 'page-step' : ''}`} noValidate>
        <label htmlFor="play-input" className="text-lg font-bold">
          {heading}
        </label>
        {step === 'name' && pinOk !== null && pinOk.title !== null && (
          <p className="text-ink-muted">{t('play:join.name_title', { title: pinOk.title })}</p>
        )}
        <input
          key={step}
          ref={inputRef}
          id="play-input"
          name={step}
          type="text"
          inputMode="text"
          autoCapitalize={step === 'entry' ? 'characters' : 'sentences'}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          aria-label={label}
          aria-describedby={step === 'name' ? 'play-input-hint play-input-count' : 'play-input-hint'}
          aria-invalid={error !== null}
          value={step === 'entry' ? (/^\d*$/.test(entry) && entry.length <= PIN_LENGTH ? entry : formatCode(entry)) : teamName}
          onChange={onChange}
          disabled={busy}
          className={`min-h-[4.5rem] w-full rounded-2 border-(length:--bw-2) border-field-edge bg-field px-4 text-center text-3xl font-bold text-ink aria-[invalid=true]:border-bad ${
            monoInput ? 'font-mono tracking-widest' : ''
          }`}
        />
        <p id="play-input-hint" className="text-sm text-ink-muted">
          {hint}
        </p>
        {step === 'name' && (
          <p id="play-input-count" className="text-right font-mono text-sm text-ink-muted">
            {nameLength}/{TEAM_NAME_MAX}
          </p>
        )}
        {error !== null && (
          <div role="alert" className="rounded-1 border-(length:--bw-2) border-bad bg-paper-2 p-3">
            <p className="font-bold">{errorText(i18n, error.code)}</p>
            {error.code === 'invalid_code' && <p>{t('play:join.invalid_hint')}</p>}
            {error.code === 'team_name_taken' && pinOk !== null && (
              <button
                type="button"
                className="mt-1 min-h-11 text-left font-bold underline underline-offset-4"
                onClick={() => {
                  askRejoin(pinOk.pin)
                }}
              >
                {t('play:rejoin.mine')}
              </button>
            )}
            {error.code === 'join_closed' && entryIsPin && (
              <button
                type="button"
                className="mt-1 min-h-11 text-left font-bold underline underline-offset-4"
                onClick={() => {
                  setPinOk({ pin: entry, title: null })
                  setReturning(true)
                  setError(null)
                  setStep('name')
                }}
              >
                {t('play:rejoin.had_team')}
              </button>
            )}
            {error.retryAfter !== null && <p>{t('play:join.retry_after', { count: error.retryAfter })}</p>}
          </div>
        )}
        <button
          type="submit"
          disabled={submitDisabled}
          className="min-h-[3.5rem] rounded-pill bg-accent px-4 text-lg font-bold text-on-accent transition-[filter,scale] duration-(--dur-fast) ease-(--ease-out) hover:enabled:brightness-110 active:enabled:scale-97 disabled:opacity-50"
        >
          {submitLabel}
        </button>
      </form>
    </main>
  )
}
