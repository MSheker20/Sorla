import { useEffect, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { AccountRequestPlace } from '@/api/types'
import { Icon } from '@/components/Icon'
import { OptionShape } from '@/components/OptionTile'

import { errorText } from './errorText'
import { requestAccount } from './studioApi'
import { btnPrimary, errorCls, helpCls, inputCls, labelCls } from './ui'

const PLACES: readonly AccountRequestPlace[] = ['school', 'club', 'organization', 'personal']
/** Sunucu doğrulamasının kaba ön denetimi; kesin karar sunucudadır. */
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

interface FieldErrors {
  name?: 'required' | 'invalid' | undefined
  email?: boolean
}

/** Giriş kartının içindeki hesap isteme formu (PC §8.2). Açık kayıt değildir: hesabı site sahibi açar. */
export function AccountRequestForm({ onBack }: { onBack: () => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [place, setPlace] = useState<AccountRequestPlace>('school')
  const [note, setNote] = useState('')
  // null: form yeni açıldı. Sonradan yalnız gönderimde değişir; odak buna bağlıdır.
  const [errors, setErrors] = useState<FieldErrors | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const busy = useRef(false)
  const nameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (errors === null || errors.name !== undefined) nameRef.current?.focus()
    else if (errors.email === true) emailRef.current?.focus()
  }, [errors])

  const onSubmit = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (busy.current) return
    const input = { name: name.trim(), email: email.trim(), place, note: note.trim(), locale: i18n.language.startsWith('tr') ? ('tr' as const) : ('en' as const) }
    const found: FieldErrors = { name: input.name === '' ? 'required' : undefined, email: !EMAIL.test(input.email) }
    setErrors(found)
    setError(null)
    if (found.name !== undefined || found.email === true) return
    busy.current = true
    setPending(true)
    try {
      await requestAccount(input)
      setSentTo(input.email)
    } catch (err) {
      const code = isApiError(err) ? err.code : 'unknown'
      if (code === 'invalid_name') setErrors({ name: 'invalid' })
      else if (code === 'invalid_email') setErrors({ email: true })
      else setError(code)
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  if (sentTo !== null) return <Sent email={sentTo} onBack={onBack} />

  const nameError = errors?.name
  const emailError = errors?.email === true
  return (
    <div className="pop-up flex flex-col gap-3">
      <button type="button" className="-mt-2 flex min-h-11 items-center gap-1.5 self-start rounded-1 text-sm font-bold" onClick={onBack}>
        <Icon name="arrow-left" />
        {t('account_request.back')}
      </button>
      <h1 className="text-2xl font-extrabold">{t('account_request.title')}</h1>
      <form
        className="mt-2 flex flex-col gap-3"
        noValidate
        onSubmit={(e) => {
          void onSubmit(e)
        }}
      >
        <label htmlFor="request-name" className={labelCls}>
          {t('account_request.name')}
        </label>
        <input
          ref={nameRef}
          id="request-name"
          autoComplete="name"
          maxLength={80}
          required
          value={name}
          aria-invalid={nameError !== undefined}
          aria-describedby={nameError === undefined ? undefined : 'request-name-error'}
          className={inputCls}
          onChange={(e) => {
            setName(e.target.value)
          }}
        />
        {nameError !== undefined && (
          <p id="request-name-error" className={errorCls}>
            {nameError === 'required' ? t('account_request.name_required') : errorText(i18n, 'invalid_name')}
          </p>
        )}
        <label htmlFor="request-email" className={labelCls}>
          {t('account_request.email')}
        </label>
        <input
          ref={emailRef}
          id="request-email"
          type="email"
          autoComplete="email"
          maxLength={254}
          required
          value={email}
          aria-invalid={emailError}
          aria-describedby={emailError ? 'request-email-error' : undefined}
          className={inputCls}
          onChange={(e) => {
            setEmail(e.target.value)
          }}
        />
        {emailError && (
          <p id="request-email-error" className={errorCls}>
            {errorText(i18n, 'invalid_email')}
          </p>
        )}
        <fieldset>
          <legend className={`${labelCls} mb-2`}>{t('account_request.place_label')}</legend>
          <div className="grid grid-cols-2 gap-2">
            {PLACES.map((p, i) => (
              <label
                key={p}
                data-opt={i}
                className="relative flex min-h-11 cursor-pointer items-center gap-2.5 rounded-1 border-(length:--bw-2) border-line bg-paper px-3 font-semibold has-checked:border-opt has-checked:bg-opt has-checked:text-opt-on has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
              >
                <input
                  type="radio"
                  name="place"
                  value={p}
                  checked={place === p}
                  className="peer absolute inset-0 cursor-pointer opacity-0"
                  onChange={() => {
                    setPlace(p)
                  }}
                />
                <span className="flex text-opt peer-checked:text-opt-on">
                  <OptionShape index={i} size="1.25rem" />
                </span>
                {t(`account_request.place.${p}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <label htmlFor="request-note" className={labelCls}>
          {t('account_request.note')} <span className="font-normal text-ink-muted">{t('account_request.optional')}</span>
        </label>
        <textarea
          id="request-note"
          rows={2}
          maxLength={500}
          value={note}
          className={`${inputCls} py-2`}
          onChange={(e) => {
            setNote(e.target.value)
          }}
        />
        <div aria-live="assertive">
          {error !== null && (
            <p role="alert" className={errorCls}>
              {errorText(i18n, error)}
            </p>
          )}
        </div>
        <button type="submit" className={btnPrimary} disabled={pending}>
          {pending ? t('account_request.sending') : t('account_request.send')}
        </button>
        <p className={helpCls}>{t('account_request.privacy')}</p>
      </form>
    </div>
  )
}

/** Gönderildi görünümü. Adresin hesabı olup olmadığını söylemez. */
function Sent({ email, onBack }: { email: string; onBack: () => void }): JSX.Element {
  const { t } = useTranslation('studio')
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    button.current?.focus()
  }, [])
  return (
    <div className="pop-up flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">{t('account_request.sent_title')}</h1>
      <p id="request-sent" className="text-md wrap-anywhere">
        {t('account_request.sent', { email })}
      </p>
      <button ref={button} type="button" className={btnPrimary} aria-describedby="request-sent" onClick={onBack}>
        {t('account_request.back')}
      </button>
    </div>
  )
}
