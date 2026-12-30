import { useEffect, useId, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { apiRequest, isApiError } from '@/api/client'
import type { FeedbackInput, FeedbackKind } from '@/api/types'
import { Icon } from '@/components/Icon'
import { OptionShape } from '@/components/OptionTile'
import { btnPrimary, btnSecondary, errorCls, helpCls, inputCls, labelCls } from '@/features/studio/ui'
import { CURRENT } from '@/lib/changelog'
import { deviceName } from '@/lib/device'
import { errorText } from '@/lib/errorText'

import { feedbackPageKey } from './feedbackPage'

const KINDS: readonly FeedbackKind[] = ['bug', 'idea', 'other']
const MAX_LENGTH = 2000

export interface FeedbackPopupProps {
  /** Mesaj hangi oturumla gider: stüdyo hesabı ya da host (oyunun sahibi adına). */
  auth: 'admin' | 'host'
  /** Pencere açıldığında bulunulan yol. */
  page: string
  /** Hata sayfasından açıldıysa hatanın kısa metni. */
  error: string
  /** Host ekranında kumanda çubuğunun üstünde durur. */
  raised: boolean
  onClose: () => void
}

/**
 * Geri bildirim penceresi (S75): sağ alt köşede, telefonda alttan açılır. Kipli değildir (`aria-modal` yok, perde yok);
 * Esc yalnız mesaj boşken kapatır ki yazılan yanlışlıkla gitmesin.
 */
export function FeedbackPopup({ auth, page, error: detail, raised, onClose }: FeedbackPopupProps): JSX.Element {
  const { t, i18n } = useTranslation('feedback')
  const uid = useId()
  const [kind, setKind] = useState<FeedbackKind>('bug')
  const [message, setMessage] = useState('')
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [sent, setSent] = useState(false)
  const busy = useRef(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const done = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const box = field.current?.closest('[data-feedback]')
    field.current?.focus()
    return () => {
      // Kullanıcı arkadaki ekrana geçtiyse odağı oradan çekmeyiz.
      const active = document.activeElement
      if (active === null || active === document.body || box?.contains(active) === true) opener?.focus()
    }
  }, [])
  useEffect(() => {
    if (sent) done.current?.focus()
  }, [sent])

  const onSubmit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (busy.current) return
    const text = message.trim()
    setMissing(text === '')
    setError(null)
    if (text === '') {
      field.current?.focus()
      return
    }
    busy.current = true
    setPending(true)
    try {
      const body: FeedbackInput = { kind, message: text, page, version: CURRENT.version, error: detail }
      await apiRequest<Record<string, never>>(auth === 'host' ? '/host/feedback' : '/feedback', { method: 'POST', auth, body })
      setSent(true)
    } catch (err) {
      setError(isApiError(err) ? err.code : 'unknown')
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  const key = feedbackPageKey(page)
  const items = [
    t(`account.${auth}`),
    key === null ? page : t(`page.${key}`),
    t('version', { version: CURRENT.version }),
    deviceName(navigator.userAgent),
    detail === '' ? '' : t('error', { error: detail }),
  ].filter((x) => x !== '')

  return (
    <div
      role="dialog"
      aria-labelledby={`${uid}-h`}
      data-feedback=""
      className={`pop-up fixed right-6 z-(--z-overlay) flex w-100 flex-col gap-3 overflow-y-auto rounded-2 border-(length:--bw-2) border-edge bg-paper p-5 text-ink shadow-(--shadow-stamp) max-md:inset-x-0 max-md:bottom-0 max-md:w-full max-md:max-h-[85dvh] max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0 max-md:pb-[calc(--spacing(5)+var(--safe-b))] print:hidden ${raised ? 'md:bottom-28 md:max-h-[calc(100dvh-9rem)]' : 'md:bottom-6 md:max-h-[calc(100dvh-3rem)]'}`}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || (!sent && message.trim() !== '')) return
        e.stopPropagation()
        onClose()
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id={`${uid}-h`} className="text-xl font-extrabold">
          {sent ? t('sent_title') : t('title')}
        </h2>
        <button type="button" className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-pill hover:bg-hover" aria-label={t('close')} onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      {sent ? (
        <>
          <p id={`${uid}-sent`}>{t(`sent.${auth}`)}</p>
          <button ref={done} type="button" data-autofocus="" className={`${btnPrimary} self-start`} aria-describedby={`${uid}-sent`} onClick={onClose}>
            {t('close')}
          </button>
        </>
      ) : (
        <form
          className="flex flex-col gap-3"
          noValidate
          onSubmit={(e) => {
            void onSubmit(e)
          }}
        >
          <fieldset>
            <legend className="sr-only">{t('kind_label')}</legend>
            <div className="grid grid-cols-3 gap-2">
              {KINDS.map((k, i) => (
                <label
                  key={k}
                  data-opt={i}
                  className="relative flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-1 border-(length:--bw-2) border-line bg-paper px-2 text-sm font-semibold has-checked:border-opt has-checked:bg-opt has-checked:text-opt-on has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
                >
                  <input
                    type="radio"
                    name={`${uid}-kind`}
                    value={k}
                    checked={kind === k}
                    className="peer absolute inset-0 cursor-pointer opacity-0"
                    onChange={() => {
                      setKind(k)
                    }}
                  />
                  <span className="flex text-opt peer-checked:text-opt-on">
                    <OptionShape index={i} size="1.125rem" />
                  </span>
                  {t(`kind.${k}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <label htmlFor={`${uid}-message`} className={labelCls}>
            {t(`message.${kind}`)}
          </label>
          <textarea
            ref={field}
            id={`${uid}-message`}
            rows={4}
            maxLength={MAX_LENGTH}
            required
            value={message}
            placeholder={t(`placeholder.${kind}`)}
            aria-invalid={missing}
            aria-describedby={`${missing ? `${uid}-missing ` : ''}${uid}-context`}
            className={`${inputCls} py-2`}
            onChange={(e) => {
              setMessage(e.target.value)
              setMissing(false)
            }}
          />
          {missing && (
            <p id={`${uid}-missing`} className={errorCls}>
              {t('required')}
            </p>
          )}
          <p id={`${uid}-context`} className={`${helpCls} wrap-anywhere`}>
            {t('context', { items: items.join(', ') })}
          </p>
          {error !== null && (
            <p role="alert" className={errorCls}>
              {errorText(i18n, error)}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <button type="submit" className={btnPrimary} disabled={pending}>
              {pending ? t('sending') : t('send')}
            </button>
            <button type="button" className={btnSecondary} onClick={onClose}>
              {t('cancel')}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
