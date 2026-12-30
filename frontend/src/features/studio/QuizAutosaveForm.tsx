import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { errorText } from './errorText'
import { QuizFields } from './QuizForm'
import { toPayload, validateForm, type QuizFormValues } from './studioLogic'
import { UnsavedChangesPrompt } from './UnsavedChanges'
import { useAutosave } from './useAutosave'
import { useUnsavedChanges } from './useUnsavedChanges'

interface QuizAutosaveFormProps {
  initial: QuizFormValues
  /** Kayıt çağrısı; sunucu hata kodunu ApiError olarak fırlatır. */
  onSave: (values: QuizFormValues) => Promise<void>
}

/** Quiz ayarları formu: Kaydet düğmesi yoktur, değişiklik kendiliğinden yazılır; durum yalnız kayıt sırasında ve hatada altta belirir. */
export function QuizAutosaveForm({ initial, onSave }: QuizAutosaveFormProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const [values, setValues] = useState(initial)
  const errors = validateForm(values)
  const invalid = Object.keys(errors).length > 0
  const { status, dirty, errorCode, flush } = useAutosave(JSON.stringify(toPayload(values)), invalid, () => onSave(values))
  const failed = status === 'invalid' || status === 'error'

  // Ayrılırken bekleyen değişiklik önce yazılır, geçiş kayıt bitince sürer; yazılamıyorsa sorulur.
  const blocker = useUnsavedChanges(dirty)
  const leaving = blocker.state === 'blocked'
  useEffect(() => {
    if (leaving && !failed) flush()
  }, [leaving, failed, flush])

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onBlur={flush}
      onSubmit={(e) => {
        e.preventDefault()
        flush()
      }}
    >
      <QuizFields
        values={values}
        errors={dirty ? errors : {}}
        onChange={(patch) => {
          setValues((v) => ({ ...v, ...patch }))
        }}
      />
      <UnsavedChangesPrompt open={leaving && failed} onLeave={() => blocker.proceed?.()} onStay={() => blocker.reset?.()} />
      {/* Canlı bölge hep durur, kutu yalnız söyleyecek sözü varken çizilir; boşken alanları örtmez. */}
      <div role="status" className="pointer-events-none sticky bottom-5 z-(--z-sticky) flex justify-end max-md:bottom-[calc(--spacing(19)+var(--safe-b))]">
        {status !== 'idle' && (
          <div className="pointer-events-auto flex flex-wrap items-center gap-x-3 rounded-2 border-(length:--bw-2) border-edge bg-paper px-4 py-2 text-sm">
            <span className={failed ? 'font-semibold text-warn' : 'text-ink-muted'}>
              {t(`editor.status.${status}`)}
              {status === 'error' && errorCode !== null && `: ${errorText(i18n, errorCode)}`}
            </span>
            {status === 'error' && (
              <button type="button" className="min-h-6.5 font-bold text-ink underline underline-offset-4" onClick={flush}>
                {t('editor.retry')}
              </button>
            )}
          </div>
        )}
      </div>
    </form>
  )
}
