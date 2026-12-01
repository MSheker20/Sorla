import { useId, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { TeamMark } from '@/components/team/TeamMark'
import { TEAM_SHAPES } from '@/components/team/shapes'

import { TEAM_COLORS, TEAM_FILLS, type IdentityValues } from './contentLogic'
import { studioText } from './errorText'
import { helpCls, labelCls } from './ui'

interface IdentityPickerProps {
  value: IdentityValues
  onChange: (next: IdentityValues) => void
  /** Yeni grupta "otomatik" seçeneği sunulur; düzenlemede kimlik her zaman açıktır. */
  allowAuto: boolean
}

const CHOICE =
  'grid size-10 cursor-pointer place-items-center rounded-1 border-(length:--bw-1) border-line bg-paper text-ink peer-checked:border-ink peer-checked:bg-paper-2 peer-checked:shadow-[inset_0_0_0_2px_currentColor] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-disabled:cursor-not-allowed peer-disabled:opacity-50'

/** Grup kimlik seçici: 20 renk × 10 şekil × 2 dolgu (DESIGN §3.1.4). Serbest renk yoktur; her seçenek klavyeyle erişilen radyodur. */
export function IdentityPicker({ value, onChange, allowAuto }: IdentityPickerProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const manual = !value.auto
  const set = (p: Partial<IdentityValues>): void => {
    onChange({ ...value, ...p })
  }
  const dyn = (key: string, opts?: Record<string, unknown>): string => studioText(i18n, key, opts)

  return (
    <div className="flex flex-col gap-4">
      {allowAuto && (
        <label className="flex min-h-10 items-center gap-2 text-md">
          <input
            type="checkbox"
            className="size-5 accent-accent"
            checked={value.auto}
            onChange={(e) => {
              set({ auto: e.target.checked })
            }}
          />
          {t('team.identity_auto')}
        </label>
      )}
      {value.auto ? (
        <p className={helpCls}>{t('team.identity_auto_help')}</p>
      ) : null}

      <fieldset className="flex flex-col gap-2" disabled={!manual}>
        <legend className={labelCls}>{t('team.color')}</legend>
        <div className="flex flex-wrap gap-2">
          {TEAM_COLORS.map((color, i) => (
            <label key={color} className="relative">
              <input
                type="radio"
                name={`${uid}-color`}
                className="peer sr-only"
                checked={value.color === color}
                aria-label={t('team.color_n', { n: i + 1 })}
                onChange={() => {
                  set({ color })
                }}
              />
              <span className={CHOICE}>
                <TeamMark team={{ color, shape: 'circle', fill: 'solid' }} size="1.5rem" />
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2" disabled={!manual}>
        <legend className={labelCls}>{t('team.shape')}</legend>
        <div className="flex flex-wrap gap-2">
          {TEAM_SHAPES.map((shape) => (
            <label key={shape} className="relative">
              <input
                type="radio"
                name={`${uid}-shape`}
                className="peer sr-only"
                checked={value.shape === shape}
                aria-label={dyn(`team.shape_name.${shape}`)}
                onChange={() => {
                  set({ shape })
                }}
              />
              <span className={CHOICE}>
                <TeamMark team={{ color: value.color, shape, fill: value.fill }} size="1.5rem" />
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2" disabled={!manual}>
        <legend className={labelCls}>{t('team.fill')}</legend>
        <div className="flex flex-wrap gap-4">
          {TEAM_FILLS.map((fill) => (
            <label key={fill} className="flex min-h-10 items-center gap-2 text-md">
              <input
                type="radio"
                name={`${uid}-fill`}
                className="size-5 accent-accent"
                checked={value.fill === fill}
                onChange={() => {
                  set({ fill })
                }}
              />
              {dyn(`team.fill_name.${fill}`)}
            </label>
          ))}
        </div>
      </fieldset>

      {manual && (
        <p className="flex items-center gap-2 text-sm text-ink-muted">
          <TeamMark
            team={{ color: value.color, shape: value.shape, fill: value.fill }}
            size="2rem"
            label={t('team.preview_label', {
              color: t('team.color_n', { n: TEAM_COLORS.indexOf(value.color) + 1 }),
              shape: dyn(`team.shape_name.${value.shape}`),
              fill: dyn(`team.fill_name.${value.fill}`),
            })}
          />
          {t('team.preview')}
        </p>
      )}
    </div>
  )
}
