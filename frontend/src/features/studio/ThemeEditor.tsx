import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useLayoutEffect, useMemo, useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { isApiError } from '@/api/client'
import type { ContrastFailure, StudioTheme } from '@/api/types'
import { Icon } from '@/components/Icon'
import { SOUND_SLOTS as SOUNDS, slotAssetKey } from '@/features/display/soundSlots'
import { usePageTitle } from '@/hooks/usePageTitle'
import { isHexColor } from '@/lib/theme'

import { checkContrast, COLOR_KEYS, contrastRatio, validColors, type ColorKey } from './contrastLogic'
import { errorText, studioText } from './errorText'
import { MediaPicker } from './MediaParts'
import { SectionTabs } from './SectionTabs'
import { packSounds, useSoundPackPreview, type PackSounds, type Sequence } from './soundPackLogic'
import { PreviewButton } from './SoundPackPreview'
import { createTheme, listThemes, patchTheme, studioKeys } from './studioApi'
import { SORLA_COLORS, sorlaColorOf } from './themeCatalog'
import {
  FONT_FAMILIES,
  FONT_SLOTS,
  IMAGE_SLOTS,
  MAX_THEME_NAME,
  SOUND_PACK_CUSTOM,
  SOUND_PACK_DAMGA,
  applySoundPack,
  clearSounds,
  currentSoundPack,
  soundPacks,
  parseContrastFailures,
  previewTheme,
  slotKind,
  themePayload,
  validateTheme,
  type ThemeErrors,
  type ThemeFormValues,
} from './themeLogic'
import { ContrastReport, ServerContrastFailures } from './ThemeParts'
import { ThemeStage } from './ThemeStage'
import { useToast } from './toastContext'
import { UnsavedGuard } from './UnsavedChanges'
import { useDirty } from './useUnsavedChanges'
import { btnIcon, btnPrimary, errorCls, helpCls, inputCls, labelCls } from './ui'

type Tab = 'color' | 'font' | 'images' | 'sound'

interface ThemeEditorProps {
  /** Yoksa yeni tema. */
  theme?: StudioTheme
  initial: ThemeFormValues
}

const GALLERY = '/studio/themes'
const SUMMARY = 'min-h-11 cursor-pointer py-2.5 font-bold'
const CLEAR = '**:scroll-mt-88 lg:**:scroll-mt-36'
const CHOICE = 'rounded-1 border-(length:--bw-2) border-line has-checked:border-accent has-checked:bg-paper-2 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus'

/**
 * Tema düzenleyici (DESIGN §5.4): ad ve Kaydet üstte, canlı sahne yanda (telefonda üstte) sabit durur. Sorla'da dört
 * sekme; güçlü temada yalnız görseller (görünümü sunucu kilitler, PC §3.4).
 */
export function ThemeEditor({ theme, initial }: ThemeEditorProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const qc = useQueryClient()
  const notify = useToast()
  const navigate = useNavigate()
  const [, setParams] = useSearchParams()
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<ThemeErrors>({})
  const [advanced, setAdvanced] = useState(false)
  /** Kayıt başarılıysa açılmaz: sayfadan çıkılıyordur. */
  const submitting = useRef(false)
  const formRef = useRef<HTMLFormElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const isNew = theme === undefined
  usePageTitle(isNew ? t('theme.new') : t('theme.edit'))
  useLayoutEffect(() => {
    if (isNew) nameRef.current?.focus()
  }, [isNew])
  const { dirty } = useDirty(values)
  const dyn = (key: string, opts?: Record<string, unknown>): string => studioText(i18n, key, opts)
  const locked = values.style !== 'stamp'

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

  /** Hatalı sekmeyi açar, ilk hatalı alana odaklanır. */
  const reveal = (tab: Tab | null, inAdvanced: boolean): void => {
    if (inAdvanced) setAdvanced(true)
    if (tab !== null) {
      setParams(
        (p) => {
          const next = new URLSearchParams(p)
          next.set('bolum', tab)
          return next
        },
        { replace: true },
      )
    }
    // Sekme çizildikten sonra.
    window.setTimeout(() => {
      const form = formRef.current
      ;(form?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? form?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]'))?.focus()
    }, 50)
  }

  const save = useMutation({
    mutationFn: (v: ThemeFormValues) => (theme === undefined ? createTheme(themePayload(v)) : patchTheme(theme.id, themePayload(v))),
    onSuccess: async () => {
      notify(t('theme.saved'))
      await qc.invalidateQueries({ queryKey: studioKeys.themes() })
      await navigate(GALLERY)
    },
    onError: (err) => {
      submitting.current = false
      if (!isApiError(err)) return
      if (err.code === 'theme_contrast_too_low') reveal('color', true)
      else if (err.code === 'theme_name_taken') nameRef.current?.focus()
    },
  })

  const submit = (e: SyntheticEvent): void => {
    e.preventDefault()
    if (submitting.current) return
    const found = validateTheme(values)
    setErrors(found)
    const keys = Object.keys(found)
    if (keys.length > 0) {
      const colors = keys.filter((k) => k.startsWith('color.'))
      const tab = found.name !== undefined ? null : colors.length > 0 ? 'color' : 'font'
      reveal(tab, colors.some((k) => k !== 'color.primary'))
      return
    }
    submitting.current = true
    save.mutate(values)
  }

  const preview = useMemo(() => previewTheme(values), [values])
  const valid = validColors(values.colors)
  const weak = valid !== null && checkContrast(valid).some((c) => !c.pass)
  const serverCode = save.isError ? (isApiError(save.error) ? save.error.code : 'unknown') : null
  const serverFailures: ContrastFailure[] =
    serverCode === 'theme_contrast_too_low' && isApiError(save.error) ? parseContrastFailures(save.error.details) : []
  const fieldErr = (key: string): string | null => {
    const code = errors[key]
    return code === undefined ? null : dyn(`theme.error.${code}`, { max: MAX_THEME_NAME })
  }
  const nameErr = fieldErr('name') ?? (serverCode === 'theme_name_taken' ? errorText(i18n, serverCode) : null)
  const mark = (bad: boolean): string | undefined => (bad ? t('theme.tab_error') : undefined)
  const colorField = (key: ColorKey, onChange: (hex: string) => void): JSX.Element => (
    <ColorField
      key={key}
      id={`${uid}-c-${key}`}
      name={dyn(`theme.color.${key}`)}
      help={dyn(`theme.color_help.${key}`)}
      value={values.colors[key]}
      error={fieldErr(`color.${key}`)}
      onChange={onChange}
    />
  )
  const known = sorlaColorOf(values.colors)

  const images = IMAGE_SLOTS.map((slot) => (
    <div key={slot} className="flex flex-col gap-1">
      <SlotPicker slot={slot} values={values} onSet={setAsset} />
      <p className={helpCls}>{dyn(`theme.image_help.${slot}`)}</p>
    </div>
  ))
  const color = (
    <>
      <div role="group" aria-label={t('theme.ready_colors')} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {SORLA_COLORS.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={known?.id === c.id}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-1 border-(length:--bw-2) border-line p-2 text-left text-sm font-bold hover:border-ink aria-pressed:border-accent aria-pressed:bg-paper-2 aria-pressed:shadow-(--shadow-stamp-accent)"
            onClick={() => {
              patch({ colors: { ...c.colors } })
            }}
          >
            <span aria-hidden="true" className="flex h-[1.5rem] w-[2.25rem] shrink-0 overflow-hidden rounded-1 border-(length:--bw-1) border-line">
              {/* Renk örneği yalnız içeriktir (tema verisi). */}
              {(['background', 'surface', 'primary'] as const).map((k) => (
                <span key={k} className="flex-1" style={{ background: c.colors[k] }} />
              ))}
            </span>
            {dyn(`theme.color_name.${c.id}`)}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-2">
        {colorField('primary', setPrimary)}
        {weak && <p className="text-sm font-semibold">{t('theme.weak_color')}</p>}
      </div>
      <details
        open={advanced}
        onToggle={(e) => {
          setAdvanced(e.currentTarget.open)
        }}
      >
        <summary className={SUMMARY}>{t('theme.advanced')}</summary>
        <div className="mt-3 flex flex-col gap-5">
          <p className={helpCls}>{t('theme.colors_help')}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            {COLOR_KEYS.filter((key) => key !== 'primary').map((key) =>
              colorField(key, (hex) => {
                setColor(key, hex)
              }),
            )}
          </div>
          <ContrastReport colors={values.colors} onApply={setColor} />
        </div>
      </details>
    </>
  )
  const font = (
    <>
      <fieldset className="flex flex-col gap-2" aria-describedby={`${uid}-font-help`}>
        <legend className="sr-only">{t('theme.font')}</legend>
        {FONT_FAMILIES.map((f) => (
          <label key={f} className={`${CHOICE} flex min-h-11 cursor-pointer items-center gap-3 px-3`}>
            <input
              type="radio"
              name={`${uid}-font`}
              className="size-5 accent-accent"
              checked={values.fontFamily === f}
              onChange={() => {
                patch({ fontFamily: f })
              }}
            />
            <span className="font-semibold">{dyn(`theme.font_${f}`)}</span>
          </label>
        ))}
      </fieldset>
      <p id={`${uid}-font-help`} className={helpCls}>
        {dyn(`theme.font_help_${values.fontFamily}`)}
      </p>
      {values.fontFamily === 'custom' && FONT_SLOTS.map((slot) => <SlotPicker key={slot} slot={slot} values={values} onSet={setAsset} />)}
      {errors.font_regular !== undefined && <p className={errorCls}>{fieldErr('font_regular')}</p>}
    </>
  )

  return (
    <form ref={formRef} noValidate aria-label={isNew ? t('theme.new') : t('theme.edit')} className="flex flex-col gap-5" onSubmit={submit}>
      <h1 className="sr-only">{isNew ? t('theme.new') : t('theme.edit')}</h1>
      {/* Sayfa kenar boşluğunu kaplar; içerik altından geçerken görünmesin. */}
      <div className="sticky top-0 z-(--z-sticky) -mx-5 -mt-5 flex flex-wrap items-end gap-2 bg-paper px-5 pt-2 pb-2 lg:-mx-8 lg:-mt-8 lg:gap-3 lg:border-b-2 lg:border-edge lg:px-8 lg:pt-5 lg:pb-3">
        <Link to={GALLERY} className={btnIcon} aria-label={t('theme.back')} title={t('theme.back')}>
          <Icon name="arrow-left" />
        </Link>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <label htmlFor={`${uid}-name`} className={`${labelCls} max-lg:sr-only`}>
            {t('theme.name')} ({t('form.required')})
          </label>
          <input
            ref={nameRef}
            id={`${uid}-name`}
            type="text"
            placeholder={t('theme.name')}
            value={values.name}
            aria-invalid={nameErr !== null}
            aria-describedby={`${uid}-msg`}
            className={`${inputCls} max-w-md`}
            onChange={(e) => {
              patch({ name: e.target.value })
            }}
          />
        </div>
        <button type="submit" className={btnPrimary} disabled={save.isPending}>
          {save.isPending ? t('form.saving') : t('detail.save')}
        </button>
        <div id={`${uid}-msg`} aria-live="assertive" className="w-full empty:hidden">
          {nameErr !== null ? (
            <p className={errorCls}>{nameErr}</p>
          ) : Object.keys(errors).length > 0 ? (
            <p className={errorCls}>{t('form.error.fix_fields')}</p>
          ) : serverCode !== null ? (
            <p className={errorCls}>{errorText(i18n, serverCode)}</p>
          ) : null}
        </div>
        <div className="w-full empty:hidden">
          <UnsavedGuard dirty={dirty && !save.isSuccess} />
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <div className="order-first max-lg:sticky max-lg:top-[3.75rem] max-lg:z-(--z-sticky) max-lg:-mx-5 max-lg:-mt-5 max-lg:border-b-2 max-lg:border-edge max-lg:bg-paper max-lg:px-5 max-lg:py-2 lg:order-last">
          <div className="lg:sticky lg:top-32">
            <ThemeStage theme={preview} compact />
            {preview.colors === null && <p className={helpCls}>{t('theme.preview_invalid')}</p>}
          </div>
        </div>
        {/* Odaklanan alan sabit başlığın ve (telefonda) önizlemenin altında kalmasın. */}
        {locked ? (
          <div className={`${CLEAR} flex min-w-0 flex-col gap-5`}>
            <p className={helpCls}>{t('theme.promo.locked')}</p>
            {images}
          </div>
        ) : (
          <div className={`${CLEAR} min-w-0`}>
            <SectionTabs
              label={t('theme.tabs')}
              tabs={[
                {
                  id: 'color',
                  label: t('theme.tab_color'),
                  error: mark(serverFailures.length > 0 || COLOR_KEYS.some((k) => errors[`color.${k}`] !== undefined)),
                  content: (
                    <>
                      {serverFailures.length > 0 && <ServerContrastFailures failures={serverFailures} />}
                      {color}
                    </>
                  ),
                },
                { id: 'font', label: t('theme.tab_font'), error: mark(errors.font_regular !== undefined), content: font },
                { id: 'images', label: t('theme.images'), content: images },
                { id: 'sound', label: t('theme.tab_sound'), content: <SoundTab values={values} onChange={setValues} onSet={setAsset} /> },
              ]}
            />
          </div>
        )}
      </div>
    </form>
  )
}

/** Paketi tanıtan üç ses: soru açıldı, süre başladı, doğru cevap. */
const TASTE: Sequence = [
  ['question', 0],
  ['start', 1.5],
  ['correct', 3],
]

/**
 * Ses sekmesi (DESIGN §7.5): Damga (yerleşik sentez, yuvalar boş) ya da bir Sorla paketi (sistem teması; 13 yuva onun
 * medyası). Yuvalar hiçbirine uymuyorsa "Özel" seçili durur ve veri olduğu gibi kalır. Yuvalar "Gelişmiş"te değişir.
 */
function SoundTab({
  values,
  onChange,
  onSet,
}: {
  values: ThemeFormValues
  onChange: (f: (v: ThemeFormValues) => ThemeFormValues) => void
  onSet: (slot: string, id: string | null, url: string) => void
}): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const themes = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes })
  const packs = soundPacks(themes.data ?? [])
  const current = currentSoundPack(values, packs)
  const preview = useSoundPackPreview()
  const option = (value: string, label: string, pick: () => void, detail: JSX.Element | null, sounds?: PackSounds): JSX.Element => (
    <div key={value} className={`${CHOICE} flex items-center gap-2 pr-2`}>
      <label className="flex min-h-14 flex-1 cursor-pointer items-center gap-3 px-3 py-2">
        <input type="radio" name={`${uid}-pack`} aria-label={label} className="size-5 shrink-0 accent-accent" checked={current === value} onChange={pick} />
        <span>
          <span className="block font-bold">{label}</span>
          {detail}
        </span>
      </label>
      {sounds !== undefined && (
        <PreviewButton
          name={label}
          active={preview.playing === value}
          onClick={() => {
            preview.toggle(value, sounds, TASTE)
          }}
        />
      )}
    </div>
  )
  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">{t('theme.sound_pack')}</legend>
        {option(
          SOUND_PACK_DAMGA,
          t('theme.sound_pack_damga'),
          () => {
            onChange(clearSounds)
          },
          <span className={`${helpCls} block`}>{t('theme.sound_pack_damga_help')}</span>,
          null,
        )}
        {packs.map((p) =>
          option(
            p.id,
            p.name.replace(/^Sorla /, ''),
            () => {
              onChange((v) => applySoundPack(v, p))
            },
            packDescription(i18n, p.name),
            packSounds(p),
          ),
        )}
        {current === SOUND_PACK_CUSTOM &&
          option(SOUND_PACK_CUSTOM, t('theme.sound_pack_custom'), () => undefined, <span className={`${helpCls} block`}>{t('theme.sound_pack_custom_help')}</span>)}
      </fieldset>
      <p className={helpCls}>{t('theme.sound_pack_help')}</p>
      <details>
        <summary className={SUMMARY}>{t('theme.sounds_advanced')}</summary>
        <div className="mt-3 flex flex-col gap-3">
          <p className={helpCls}>{t('theme.sounds_help')}</p>
          {SOUNDS.map((sound) => {
            const slot = slotAssetKey(sound)
            const url = values.assets[slot]?.url
            return (
              <div key={slot} className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <SlotPicker slot={slot} values={values} onSet={onSet} removeLabel={t('theme.sound_default')} />
                </div>
                {/* Seçili dosyanın kendi oynatıcısı vardır; boş yuva yerleşik sesi dinletir. */}
                {url === undefined && (
                  <PreviewButton
                    name={studioText(i18n, `theme.slot.${slot}`)}
                    active={preview.playing === slot}
                    onClick={() => {
                      preview.toggle(slot, null, [[sound, 0]])
                    }}
                  />
                )}
              </div>
            )
          })}
        </div>
      </details>
    </>
  )
}

/** Seed paket adı → açıklama anahtarı (sounds.go). Bilinmeyen sistem paketi açıklamasız görünür. */
const PACK_DESCRIPTIONS: Record<string, string | undefined> = {
  'Sorla Sade': 'sade',
  'Sorla Egzotik': 'egzotik',
  'Sorla Gerilim': 'gerilim',
  'Sorla Kalem': 'kalem',
}

function packDescription(i18n: Parameters<typeof studioText>[0], name: string): JSX.Element | null {
  const key = PACK_DESCRIPTIONS[name]
  if (key === undefined) return null
  return <span className={`${helpCls} block`}>{studioText(i18n, `theme.sound_pack_desc.${key}`)}</span>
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
