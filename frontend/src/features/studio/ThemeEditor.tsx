import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useLayoutEffect, useMemo, useRef, useState, type JSX, type SyntheticEvent } from 'react'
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
import { StylePicker } from './StylePicker'
import { SoundPackDialog } from './SoundPackPreview'
import { packSounds, useSoundPackPreview, type PackSounds } from './soundPackLogic'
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
  /** Şablon kartıyla paylaşılan geçiş adı: kart önizlemeye büyür. */
  morphName?: string
  onDone: (saved: StudioTheme) => void
  onCancel: () => void
}

/** Tema düzenleyici (DESIGN §4): ad, altı renk, yazı tipi, logo ve ses yuvaları, canlı önizleme, kontrast raporu. */
export function ThemeEditor({ theme, initial, morphName, onDone, onCancel }: ThemeEditorProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const qc = useQueryClient()
  const notify = useToast()
  const [values, setValues] = useState<ThemeFormValues>(() =>
    theme === undefined ? (initial ?? emptyThemeValues()) : themeValues(theme),
  )
  const [errors, setErrors] = useState<ThemeErrors>({})
  const submitting = useRef(false)
  // Düzenleyici sayfanın üstünde açılır: alttaki bir karttan açılınca odakla birlikte görünür alana gelir.
  const nameRef = useRef<HTMLInputElement>(null)
  // Layout effect: kaydırma, geçişin yeni konumu ölçülmeden önce olur.
  useLayoutEffect(() => {
    nameRef.current?.focus()
  }, [])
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
          ref={nameRef}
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
        <ThemePreview theme={preview} morphName={morphName} />
      </div>

      <StylePicker values={values} onChange={setValues} />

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
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const themes = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes })
  const packs = soundPacks(themes.data ?? [])
  const current = currentSoundPack(values, packs)
  const preview = useSoundPackPreview()
  const [open, setOpen] = useState<{ key: string; name: string; sounds: PackSounds } | null>(null)
  const option = (
    value: string,
    label: string,
    pick: () => void,
    detail: JSX.Element | null,
    sounds?: PackSounds,
  ): JSX.Element => {
    const disabled = sounds === undefined
    return (
      <div key={value} className={PACK_CARD}>
        <label className="flex cursor-pointer flex-col gap-1 after:absolute after:inset-0 after:content-['']">
          <input
            type="radio"
            name={`${uid}-pack`}
            value={value}
            checked={current === value}
            disabled={disabled}
            aria-label={label}
            className="sr-only"
            onChange={pick}
          />
          <span className="font-bold">{label}</span>
          {detail}
        </label>
        <div className="relative z-10 mt-auto flex flex-wrap items-center gap-2">
          {sounds !== undefined && (
            <>
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={t('theme.sound_pack_all', { name: label })}
                className={`${btnSecondary} px-3`}
                onClick={() => {
                  setOpen({ key: value, name: label, sounds })
                }}
              >
                {t('theme.sound_pack_open')}
              </button>
            </>
          )}
        </div>
        {!disabled && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-3 right-3 z-10 rounded-1 border-(length:--bw-1) border-line bg-paper px-2 py-0.5 text-xs font-bold text-ink group-hover:border-ink group-has-checked:border-accent group-has-checked:bg-accent group-has-checked:text-on-accent"
          >
            {current === value ? `✓ ${t('theme.sound_pack_selected')}` : t('theme.sound_pack_pick')}
          </span>
        )}
      </div>
    )
  }
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className={labelCls}>{t('theme.sound_pack')}</legend>
      <p className={helpCls}>{t('theme.sound_pack_help')}</p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-3">
        {option(
          SOUND_PACK_DAMGA,
          t('theme.sound_pack_damga'),
          () => {
            onChange(clearSounds)
          },
          <span className={helpCls}>{t('theme.sound_pack_damga_help')}</span>,
          null,
        )}
        {packs.map((p) =>
          option(
            p.id,
            p.name,
            () => {
              onChange((v) => applySoundPack(v, p))
            },
            packDescription(i18n, p.name),
            packSounds(p),
          ),
        )}
        {current === SOUND_PACK_CUSTOM &&
          option(
            SOUND_PACK_CUSTOM,
            t('theme.sound_pack_custom'),
            () => undefined,
            <span className={helpCls}>{t('theme.sound_pack_custom_help')}</span>,
          )}
      </div>
      {open !== null && (
        <SoundPackDialog
          packKey={open.key}
          name={open.name}
          sounds={open.sounds}
          preview={preview}
          onClose={() => {
            setOpen(null)
          }}
        />
      )}
    </fieldset>
  )
}

/** Seed paket adı → açıklama anahtarı (sounds.go). Bilinmeyen sistem paketi açıklamasız görünür. */
const PACK_DESCRIPTIONS: Record<string, string | undefined> = {
  'Sorla Sade': 'sade',
  'Sorla Egzotik': 'egzotik',
  'Sorla Gerilim': 'gerilim',
  'Sorla Kalem': 'kalem',
  'Sorla Minimal': 'minimal',
  'Sorla Kara Tahta': 'chalk',
  'Sorla Cyberpunk': 'cyberpunk',
  'Sorla Arcade': 'arcade',
  'Sorla TV Stüdyosu': 'studio',
  'Sorla Uzay': 'space',
}

function packDescription(i18n: Parameters<typeof studioText>[0], name: string): JSX.Element | null {
  const key = PACK_DESCRIPTIONS[name]
  if (key === undefined) return null
  return <span className={helpCls}>{studioText(i18n, `theme.sound_pack_desc.${key}`)}</span>
}

/** Ses paketi kartı: radyo gizli, etiket `after:` ile tüm kartı kaplar; düğmeler üstte (z-10). Seçili kart koyu kenar + damga gölgesi. */
const PACK_CARD =
  'group relative flex min-h-28 flex-col gap-3 rounded-2 border-(length:--bw-2) border-line bg-paper p-3 text-ink has-checked:border-accent has-checked:bg-paper-2 has-checked:shadow-(--shadow-stamp-accent) has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus has-[input:disabled]:opacity-70'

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
