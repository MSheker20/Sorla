import { useId, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { parseYouTubeId, type Errors, type VideoValues } from './contentLogic'
import { errorCls, helpCls, inputCls, labelCls } from './ui'
import { VideoTrimmer } from './VideoTrimmer'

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
  const videoId = parseYouTubeId(values.videoUrl)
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
      <p id={`${uid}-video-msg`} className={shown.video !== undefined ? errorCls : hasVideo ? 'sr-only' : helpCls}>
        {shown.video !== undefined ? t('form.error.invalid_video_url') : t('question.video_help')}
      </p>
      {hasVideo && (
        <>
          {videoId !== null && (
            <VideoTrimmer
              key={videoId}
              videoId={videoId}
              trim={{
                range: { start: values.videoStart, end: values.videoEnd },
                invalid: shown.video_range !== undefined,
                onChange: ({ start, end }) => {
                  patch({ videoStart: start, videoEnd: end })
                },
              }}
            />
          )}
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
