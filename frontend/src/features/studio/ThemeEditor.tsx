import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useMemo, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { ContrastFailure, StudioTheme } from '@/api/types'
import { isHexColor } from '@/lib/theme'

import { COLOR_KEYS, contrastRatio, type ColorKey } from './contrastLogic'
import { errorText, studioText } from './errorText'
import { MediaPicker } from './MediaParts'
import { createTheme, listThemes, patchTheme, studioKeys } from './studioApi'
import {
  FONT_FAMILIES,
  FONT_SLOTS,
  IMAGE_SLOTS,
  MAX_THEME_NAME,
  SOUND_PACK_CUSTOM,
  SOUND_PACK_DAMGA,
  SOUND_SLOTS,
  applySoundPack,
  clearSounds,
  currentSoundPack,
  emptyThemeValues,
  soundPacks,
  parseContrastFailures,
  previewTheme,
  slotKind,
  themePayload,
  themeValues,
  validateTheme,
  type ThemeErrors,
  type ThemeFormValues,
} from './themeLogic'
import { ContrastReport, ServerContrastFailures, ThemePreview } from './ThemeParts'
import { useToast } from './toastContext'
import { UnsavedGuard } from './UnsavedChanges'
import { useDirty } from './useUnsavedChanges'
import { btnPrimary, btnSecondary, errorCls, helpCls, inputCls, labelCls, panelCls } from './ui'

interface ThemeEditorProps {
  /** Yoksa yeni tema. */
  theme?: StudioTheme
  /** Yeni tema için başlangıç değerleri (şablon kopyası); yoksa Kâğıt varsayılanı. */
  initial?: ThemeFormValues
  onDone: (saved: StudioTheme) => void
  onCancel: () => void
}

/** Tema düzenleyici (DESIGN §4): ad, altı renk, yazı tipi, logo ve ses yuvaları, canlı önizleme, kontrast raporu. */
export function ThemeEditor({ theme, initial, onDone, onCancel }: ThemeEditorProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const qc = useQueryClient()
  const notify = useToast()
  const [values, setValues] = useState<ThemeFormValues>(() =>
    theme === undefined ? (initial ?? emptyThemeValues()) : themeValues(theme),
  )
  const [errors, setErrors] = useState<ThemeErrors>({})
  const submitting = useRef(false)
  const { dirty } = useDirty(values)
  const dyn = (key: string, opts?: Record<string, unknown>): string => studioText(i18n, key, opts)

  const patch = (p: Partial<ThemeFormValues>): void => {
    setValues((v) => ({ ...v, ...p }))
  }
  const setColor = (key: ColorKey, hex: string): void => {
    setValues((v) => ({ ...v, colors: { ...v.colors, [key]: hex } }))
  }
  /** Birincil renk değişince `on_primary`, zemin/metin arasından en yüksek kontrastlıdır (DESIGN §4.1). */
  const setPrimary = (hex: string): void => {
    setValues((v) => {
      const colors = { ...v.colors, primary: hex }
      if (isHexColor(hex) && isHexColor(v.colors.background) && isHexColor(v.colors.text)) {
        colors.on_primary =
          contrastRatio(v.colors.background, hex) >= contrastRatio(v.colors.text, hex)
            ? v.colors.background
            : v.colors.text
      }
      return { ...v, colors }
    })
  }
  const setAsset = (slot: string, id: string | null, url: string): void => {
    setValues((v) => {
      const rest = Object.fromEntries(Object.entries(v.assets).filter(([k]) => k !== slot))
      return {
        ...v,
        assets: id === null ? rest : { ...rest, [slot]: { id, url } },
      }
    })
  }

  const save = useMutation({
    mutationFn: (v: ThemeFormValues) =>
      theme === undefined ? createTheme(themePayload(v)) : patchTheme(theme.id, themePayload(v)),
    onSuccess: async (saved) => {
      notify(t('theme.saved'))
      await qc.invalidateQueries({ queryKey: studioKeys.themes() })
      onDone(saved)
    },
    onSettled: () => {
      submitting.current = false
    },
  })

  const submit = (e: SyntheticEvent): void => {
    e.preventDefault()
    if (submitting.current) return
    const found = validateTheme(values)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    submitting.current = true
    save.mutate(values)
  }

  const preview = useMemo(() => previewTheme(values), [values])
  const serverCode = save.isError ? (isApiError(save.error) ? save.error.code : 'unknown') : null
  const serverFailures: ContrastFailure[] =
    serverCode === 'theme_contrast_too_low' && isApiError(save.error) ? parseContrastFailures(save.error.details) : []
  const heading = theme === undefined ? t('theme.new') : t('theme.edit')
  const fieldErr = (key: string): string | null => {
    const code = errors[key]
    return code === undefined ? null : dyn(`theme.error.${code}`, { max: MAX_THEME_NAME })
  }
  const nameErr = fieldErr('name')

  return (
    <form noValidate aria-label={heading} className={`${panelCls} flex max-w-4xl flex-col gap-6`} onSubmit={submit}>
      <UnsavedGuard dirty={dirty && !save.isSuccess} />
      <h2 className="text-lg font-bold">{heading}</h2>

      <div className="flex flex-col gap-2">
        <label htmlFor={`${uid}-name`} className={labelCls}>
          {t('theme.name')} ({t('form.required')})
        </label>
        <input
          id={`${uid}-name`}
          type="text"
          value={values.name}
          aria-invalid={nameErr !== null}
          aria-describedby={`${uid}-name-msg`}
          className={`${inputCls} max-w-md`}
          onChange={(e) => {
            patch({ name: e.target.value })
          }}
        />
        <p id={`${uid}-name-msg`} className={nameErr !== null ? errorCls : helpCls}>
          {nameErr ?? t('theme.name_help', { max: MAX_THEME_NAME })}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <ColorField
          id={`${uid}-c-primary`}
          name={dyn('theme.color.primary')}
          help={dyn('theme.color_help.primary')}
          value={values.colors.primary}
          error={fieldErr('color.primary')}
          onChange={setPrimary}
        />
        <ThemePreview theme={preview} />
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className={labelCls}>{t('theme.font')}</legend>
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-font`} className="sr-only">
            {t('theme.font')}
          </label>
          <select
            id={`${uid}-font`}
            className={`${inputCls} max-w-xs`}
            value={values.fontFamily}
            onChange={(e) => {
              patch({
                fontFamily: FONT_FAMILIES.find((f) => f === e.target.value) ?? 'system',
              })
            }}
          >
            {FONT_FAMILIES.map((f) => (
              <option key={f} value={f}>
                {dyn(`theme.font_${f}`)}
              </option>
            ))}
          </select>
          <p className={helpCls}>{dyn(`theme.font_help_${values.fontFamily}`)}</p>
        </div>
        {values.fontFamily === 'custom' && (
          <div className="grid gap-3 md:grid-cols-2">
            {FONT_SLOTS.map((slot) => (
              <SlotPicker key={slot} slot={slot} values={values} onSet={setAsset} />
            ))}
            {errors.font_regular !== undefined && (
              <p className={errorCls}>{dyn(`theme.error.${errors.font_regular}`)}</p>
            )}
          </div>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className={labelCls}>{t('theme.images')}</legend>
        <p className={helpCls}>{t('theme.images_help')}</p>
        <div className="grid gap-3 md:grid-cols-2">
          {IMAGE_SLOTS.map((slot) => (
            <SlotPicker key={slot} slot={slot} values={values} onSet={setAsset} />
          ))}
        </div>
      </fieldset>

      <SoundPackPicker values={values} onChange={setValues} />

      <details className="flex flex-col gap-4">
        <summary className="min-h-11 cursor-pointer font-bold">{t('theme.advanced')}</summary>
        <p className={helpCls}>{t('theme.advanced_help')}</p>
        <fieldset className="mt-3 flex flex-col gap-3">
          <legend className={labelCls}>{t('theme.colors')}</legend>
          <p className={helpCls}>{t('theme.colors_help')}</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {COLOR_KEYS.filter((key) => key !== 'primary').map((key) => (
              <ColorField
                key={key}
                id={`${uid}-c-${key}`}
                name={dyn(`theme.color.${key}`)}
                help={dyn(`theme.color_help.${key}`)}
                value={values.colors[key]}
                error={fieldErr(`color.${key}`)}
                onChange={(hex) => {
                  setColor(key, hex)
                }}
              />
            ))}
          </div>
        </fieldset>
        <ContrastReport colors={values.colors} onApply={setColor} />
        <fieldset className="flex flex-col gap-3">
          <legend className={labelCls}>{t('theme.sounds')}</legend>
          <p className={helpCls}>{t('theme.sounds_help')}</p>
          <div className="grid gap-3 md:grid-cols-2">
            {SOUND_SLOTS.map((slot) => (
              <SlotPicker
                key={slot}
                slot={slot}
                values={values}
                onSet={setAsset}
                removeLabel={t('theme.sound_default')}
              />
            ))}
          </div>
        </fieldset>
      </details>

      <div aria-live="assertive" className="flex flex-col gap-2">
        {Object.keys(errors).length > 0 && (
          <p role="alert" className={errorCls}>
            {t('form.error.fix_fields')}
          </p>
        )}
        {serverCode !== null && (
          <p role="alert" className={errorCls}>
            {errorText(i18n, serverCode)}
          </p>
        )}
        {serverFailures.length > 0 && <ServerContrastFailures failures={serverFailures} />}
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="submit" className={btnPrimary} disabled={save.isPending}>
          {save.isPending ? t('form.saving') : t('detail.save')}
        </button>
        <button type="button" className={btnSecondary} onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  )
}

/**
 * Ses paketi seçimi (DESIGN §7.5): Damga (yerleşik sentez, ses yuvaları boş) ya da bir Sorla paketi (sistem
 * teması; 13 yuva onun medyası). Seçim forma hemen yazılır, kayıt ayrıca yapılır. Yuvalar elle değiştiyse "Özel".
 */
function SoundPackPicker({
  values,
  onChange,
}: {
  values: ThemeFormValues
  onChange: (f: (v: ThemeFormValues) => ThemeFormValues) => void
}): JSX.Element {
  const { t } = useTranslation('studio')
  const uid = useId()
  const themes = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes })
  const packs = soundPacks(themes.data ?? [])
  const current = currentSoundPack(values, packs)
  const option = (value: string, label: string, pick: () => void, disabled = false): JSX.Element => (
    <label key={value} className={`flex min-h-11 items-center gap-2 ${disabled ? 'opacity-70' : 'cursor-pointer'}`}>
      <input
        type="radio"
        name={`${uid}-pack`}
        value={value}
        checked={current === value}
        disabled={disabled}
        className="size-5"
        onChange={pick}
      />
      <span>{label}</span>
    </label>
  )
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className={labelCls}>{t('theme.sound_pack')}</legend>
      <p className={helpCls}>{t('theme.sound_pack_help')}</p>
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        {option(SOUND_PACK_DAMGA, t('theme.sound_pack_damga'), () => {
          onChange(clearSounds)
        })}
        {packs.map((p) =>
          option(p.id, p.name, () => {
            onChange((v) => applySoundPack(v, p))
          }),
        )}
        {current === SOUND_PACK_CUSTOM && option(SOUND_PACK_CUSTOM, t('theme.sound_pack_custom'), () => undefined, true)}
      </div>
    </fieldset>
  )
}

function SlotPicker({
  slot,
  values,
  onSet,
  removeLabel,
}: {
  slot: string
  values: ThemeFormValues
  onSet: (slot: string, id: string | null, url: string) => void
  removeLabel?: string
}): JSX.Element {
  const { i18n } = useTranslation('studio')
  const sel = values.assets[slot]
  const props = removeLabel === undefined ? {} : { removeLabel }
  return (
    <MediaPicker
      kind={slotKind(slot)}
      label={studioText(i18n, `theme.slot.${slot}`)}
      value={sel?.id ?? null}
      fallbackUrl={sel?.url}
      onChange={(id, asset) => {
        onSet(slot, id, asset?.url ?? '')
      }}
      {...props}
    />
  )
}

/** Renk girişi + hex alanı; yalnız `#RRGGBB`. Renk girişi tarayıcı palet seçicisidir (klavye için hex alanı asıl alandır). */
function ColorField({
  id,
  name,
  help,
  value,
  error,
  onChange,
}: {
  id: string
  name: string
  help: string
  value: string
  error: string | null
  onChange: (hex: string) => void
}): JSX.Element {
  const { t } = useTranslation('studio')
  const picker = isHexColor(value) ? value.toLowerCase() : '#000000'
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${id}-hex`} className={labelCls}>
        {name}
      </label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={picker}
          aria-label={t('theme.color_picker', { name })}
          className="size-10 shrink-0 cursor-pointer rounded-1 border-(length:--bw-1) border-line bg-paper p-1"
          onChange={(e) => {
            onChange(e.target.value)
          }}
        />
        <input
          id={`${id}-hex`}
          type="text"
          value={value}
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={error !== null}
          aria-describedby={`${id}-msg`}
          className={`${inputCls} font-mono`}
          onChange={(e) => {
            onChange(e.target.value.trim())
          }}
        />
      </div>
      <p id={`${id}-msg`} className={error !== null ? errorCls : helpCls}>
        {error ?? help}
      </p>
    </div>
  )
}
