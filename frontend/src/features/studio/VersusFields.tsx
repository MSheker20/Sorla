import { useId, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { Icon } from '@/components/Icon'
import type { Locale } from '@/api/types'

import { MAX_ENTRIES, MAX_ENTRY, MIN_ENTRIES, bracketInfo, filledEntries, moveId, moveTo, newEntry, type EntryValues, type Errors, type QuestionFormValues } from './contentLogic'
import { studioText } from './errorText'
import { MediaPicker } from './MediaParts'
import { btnSecondary, errorCls, helpCls, inputCls } from './ui'

const ICON_BTN =
  'inline-flex size-11 shrink-0 items-center justify-center rounded-1 border-(length:--bw-2) border-edge text-md font-bold hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40'

interface Props {
  values: QuestionFormValues
  lang: Locale
  defaultLocale: Locale
  errors: Errors
  onChange: (p: Partial<QuestionFormValues>) => void
}

/** "O mu bu mu" girişleri ve ayarları (PC §3.8b). Sürüklemenin klavye karşılığı ↑/↓ düğmeleridir. */
export function VersusFields({ values, lang, defaultLocale, errors, onChange }: Props): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [imageOpen, setImageOpen] = useState<string | null>(null)
  const { entries } = values
  const keys = entries.map((e) => e.key)
  const count = filledEntries(values).length
  const language = studioText(i18n, `locale.${lang}`)
  const update = (key: string, p: Partial<EntryValues>): void => {
    onChange({ entries: entries.map((e) => (e.key === key ? { ...e, ...p } : e)) })
  }
  const reorder = (next: string[] | null): void => {
    if (next !== null) onChange({ entries: next.flatMap((k) => entries.filter((e) => e.key === k)) })
  }

  const info = (): string => {
    const { matches, rounds, seconds } = bracketInfo(count)
    const time =
      seconds < 60
        ? t('versus.seconds', { n: seconds })
        : t('versus.minutes', { n: new Intl.NumberFormat(i18n.language).format(Math.ceil(seconds / 30) / 2) })
    return t('versus.info', { entries: count, matches, rounds, time })
  }

  return (
    <fieldset className="flex flex-col gap-3" aria-describedby={`${uid}-help`}>
      <legend className="pb-2 font-mono text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('versus.entries')}</legend>
      <p id={`${uid}-help`} className={helpCls}>
        {t('versus.help')}
      </p>
      <ol className="flex flex-col gap-2">
        {entries.map((e, i) => {
          const n = i + 1
          const code = errors[`entry.${e.key}.${lang}`] ?? errors[`entry.${e.key}.${defaultLocale}`]
          const id = `${uid}-${e.key}`
          return (
            <li
              key={e.key}
              className={`flex flex-col gap-2 rounded-2 border-(length:--bw-2) p-2 ${over === e.key && drag !== e.key ? 'border-accent' : 'border-edge'} ${drag === e.key ? 'opacity-50' : ''}`}
              onDragOver={(ev) => {
                if (drag === null) return
                ev.preventDefault()
                setOver(e.key)
              }}
              onDrop={(ev) => {
                if (drag === null) return
                ev.preventDefault()
                reorder(moveTo(keys, drag, i))
              }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span
                  draggable
                  title={t('versus.drag')}
                  className="flex size-11 shrink-0 cursor-grab items-center justify-center rounded-1 bg-paper-2 font-mono font-bold"
                  aria-hidden="true"
                  onDragStart={(ev) => {
                    ev.dataTransfer.effectAllowed = 'move'
                    ev.dataTransfer.setData('text/plain', e.key)
                    setDrag(e.key)
                  }}
                  onDragEnd={() => {
                    setDrag(null)
                    setOver(null)
                  }}
                >
                  {n}
                </span>
                <div className="min-w-0 flex-1 basis-48">
                  <input
                    id={id}
                    type="text"
                    lang={lang}
                    className={inputCls}
                    value={e.text[lang] ?? ''}
                    aria-label={t('versus.entry_in', { n, language })}
                    aria-invalid={code !== undefined}
                    aria-describedby={code !== undefined ? `${id}-msg` : undefined}
                    onChange={(ev) => {
                      update(e.key, { text: { ...e.text, [lang]: ev.target.value } })
                    }}
                  />
                </div>
                <button
                  type="button"
                  className={`${btnSecondary} ${e.imageAssetId !== null ? 'bg-ink! text-paper!' : ''}`}
                  aria-expanded={imageOpen === e.key}
                  aria-label={t('versus.image', { n })}
                  onClick={() => {
                    setImageOpen((cur) => (cur === e.key ? null : e.key))
                  }}
                >
                  {t('versus.image_button')}
                  {e.imageAssetId !== null ? ' ●' : ''}
                </button>
                <button
                  type="button"
                  className={ICON_BTN}
                  disabled={i === 0}
                  aria-label={t('versus.move_up', { n })}
                  onClick={() => {
                    reorder(moveId(keys, e.key, -1))
                  }}
                >
                  <Icon name="arrow-up" />
                </button>
                <button
                  type="button"
                  className={ICON_BTN}
                  disabled={i === entries.length - 1}
                  aria-label={t('versus.move_down', { n })}
                  onClick={() => {
                    reorder(moveId(keys, e.key, 1))
                  }}
                >
                  <Icon name="arrow-down" />
                </button>
                <button
                  type="button"
                  className={ICON_BTN}
                  disabled={entries.length <= MIN_ENTRIES}
                  aria-label={t('versus.remove', { n })}
                  onClick={() => {
                    onChange({ entries: entries.filter((x) => x.key !== e.key) })
                  }}
                >
                  <Icon name="x" />
                </button>
              </div>
              {code !== undefined && (
                <p id={`${id}-msg`} className={errorCls}>
                  {studioText(i18n, `form.error.${code}`, { max: MAX_ENTRY })}
                </p>
              )}
              {imageOpen === e.key && (
                <MediaPicker
                  kind="image"
                  label={t('versus.image', { n })}
                  value={e.imageAssetId}
                  onChange={(imageAssetId) => {
                    update(e.key, { imageAssetId })
                  }}
                />
              )}
            </li>
          )
        })}
      </ol>
      {errors.entries !== undefined && <p className={errorCls}>{t('form.error.entry_count', { min: MIN_ENTRIES, max: MAX_ENTRIES })}</p>}
      {entries.length < MAX_ENTRIES ? (
        <div>
          <button
            type="button"
            className={`${btnSecondary} border-dashed`}
            onClick={() => {
              onChange({ entries: [...entries, newEntry()] })
            }}
          >
            <span aria-hidden="true">+ </span>
            {t('versus.add')}
          </button>
        </div>
      ) : (
        <p className={helpCls}>{t('versus.full', { max: MAX_ENTRIES })}</p>
      )}
      {count >= MIN_ENTRIES && (
        <p role="status" className="font-mono text-sm font-semibold">
          {info()}
        </p>
      )}
      {(
        [
          ['shuffle', 'shuffleEntries'],
          ['live_tally', 'liveTally'],
        ] as const
      ).map(([key, field]) => (
        <div key={key} className="flex flex-col gap-1">
          <label className="flex min-h-11 items-center gap-3 text-sm font-bold">
            <input
              type="checkbox"
              className="size-5 accent-accent"
              checked={values[field]}
              aria-describedby={`${uid}-${key}`}
              onChange={(e) => {
                onChange({ [field]: e.target.checked })
              }}
            />
            {t(`versus.${key}`)}
          </label>
          <p id={`${uid}-${key}`} className={helpCls}>
            {t(`versus.${key}_help`)}
          </p>
        </div>
      ))}
    </fieldset>
  )
}
