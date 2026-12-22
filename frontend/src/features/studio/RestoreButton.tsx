import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { isApiError } from '@/api/client'
import { Icon } from '@/components/Icon'

import { errorText } from './errorText'
import { restoreQuiz } from './studioApi'
import { useToast } from './toastContext'
import { btnSecondary, errorCls } from './ui'

/** Quiz yedeğini (.zip) seçtirir, yükler ve açılan quiz'e gider. */
export function RestoreButton(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const navigate = useNavigate()
  const notify = useToast()
  const inputRef = useRef<HTMLInputElement>(null)
  const restore = useMutation({
    mutationFn: restoreQuiz,
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ['studio'] })
      notify(
        [
          t('restore.done'),
          res.missing_media > 0 && t('restore.missing_media', { count: res.missing_media }),
          res.missing_theme !== '' && t('restore.missing_theme', { name: res.missing_theme }),
        ]
          .filter(Boolean)
          .join(' '),
      )
      await navigate(`/studio/quizzes/${res.quiz_id}`)
    },
  })
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        className={`${btnSecondary} max-sm:size-11 max-sm:px-0`}
        disabled={restore.isPending}
        onClick={() => {
          inputRef.current?.click()
        }}
      >
        <Icon name="upload" className="size-4.5" />
        <span className="max-sm:sr-only">{restore.isPending ? t('restore.busy') : t('restore.open')}</span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".zip"
        hidden
        aria-label={t('restore.file')}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file !== undefined) restore.mutate(file)
        }}
      />
      {restore.isError && (
        <p role="alert" className={errorCls}>
          {errorText(i18n, isApiError(restore.error) ? restore.error.code : 'unknown')}
        </p>
      )}
    </div>
  )
}
