import { useId, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { Errors, VideoValues } from './contentLogic'
import { errorCls, helpCls, inputCls, labelCls } from './ui'

/** YouTube adresi, başlangıç/bitiş ve oynatma kipi (soru ve ara slayt editöründe ortak). */
export function VideoFields({
  values,
  errors: shown,
  onChange: patch,
}: {
  values: VideoValues
  errors: Errors
  onChange: (p: Partial<VideoValues>) => void
}): JSX.Element {
  const { t } = useTranslation('studio')
  const uid = useId()
  const hasVideo = values.videoUrl.trim() !== ''
  return (
    <>
      <label htmlFor={`${uid}-video`} className={labelCls}>
        {t('question.video')}
      </label>
      <input
        id={`${uid}-video`}
        type="url"
        inputMode="url"
        placeholder="https://youtu.be/…"
        className={inputCls}
        value={values.videoUrl}
        aria-invalid={shown.video !== undefined}
        aria-describedby={`${uid}-video-msg`}
        onChange={(e) => {
          patch({ videoUrl: e.target.value })
        }}
      />
      <p id={`${uid}-video-msg`} className={shown.video !== undefined ? errorCls : helpCls}>
        {shown.video !== undefined ? t('form.error.invalid_video_url') : t('question.video_help')}
      </p>
      {hasVideo && (
        <>
          <RangeFields
            start={values.videoStart}
            end={values.videoEnd}
            invalid={shown.video_range !== undefined}
            onStart={(videoStart) => {
              patch({ videoStart })
            }}
            onEnd={(videoEnd) => {
              patch({ videoEnd })
            }}
          />
          <label htmlFor={`${uid}-vplay`} className={labelCls}>
            {t('question.video_playback')}
          </label>
          <select
            id={`${uid}-vplay`}
            className={inputCls}
            value={values.videoAutoplay ? 'auto' : 'host'}
            onChange={(e) => {
              patch({ videoAutoplay: e.target.value === 'auto' })
            }}
          >
            <option value="host">{t('question.video_playback_host')}</option>
            <option value="auto">{t('question.video_playback_auto')}</option>
          </select>
        </>
      )}
    </>
  )
}

/** Başlangıç ve bitiş (saniye ya da dk:sn); video ve soru sesinde ortak. */
export function RangeFields({
  start,
  end,
  invalid,
  onStart,
  onEnd,
}: {
  start: string
  end: string
  invalid: boolean
  onStart: (v: string) => void
  onEnd: (v: string) => void
}): JSX.Element {
  const { t } = useTranslation('studio')
  const uid = useId()
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}-vstart`} className={labelCls}>
            {t('question.video_start')}
          </label>
          <input
            id={`${uid}-vstart`}
            type="text"
            inputMode="numeric"
            placeholder="0:00"
            className={inputCls}
            value={start}
            aria-invalid={invalid}
            aria-describedby={`${uid}-vrange-msg`}
            onChange={(e) => {
              onStart(e.target.value)
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}-vend`} className={labelCls}>
            {t('question.video_end')}
          </label>
          <input
            id={`${uid}-vend`}
            type="text"
            inputMode="numeric"
            placeholder={t('question.video_end_placeholder')}
            className={inputCls}
            value={end}
            aria-invalid={invalid}
            aria-describedby={`${uid}-vrange-msg`}
            onChange={(e) => {
              onEnd(e.target.value)
            }}
          />
        </div>
      </div>
      <p id={`${uid}-vrange-msg`} className={invalid ? errorCls : helpCls}>
        {invalid ? t('form.error.video_range') : t('question.video_range_help')}
      </p>
    </>
  )
}
