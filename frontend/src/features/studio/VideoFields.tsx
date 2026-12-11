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
                value={values.videoStart}
                aria-invalid={shown.video_range !== undefined}
                aria-describedby={`${uid}-vrange-msg`}
                onChange={(e) => {
                  patch({ videoStart: e.target.value })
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
                value={values.videoEnd}
                aria-invalid={shown.video_range !== undefined}
                aria-describedby={`${uid}-vrange-msg`}
                onChange={(e) => {
                  patch({ videoEnd: e.target.value })
                }}
              />
            </div>
          </div>
          <p id={`${uid}-vrange-msg`} className={shown.video_range !== undefined ? errorCls : helpCls}>
            {shown.video_range !== undefined ? t('form.error.video_range') : t('question.video_range_help')}
          </p>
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
