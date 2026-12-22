import type { JSX } from 'react'

import { themeMode } from '@/lib/theme'

import type { RawColors } from './contrastLogic'

/**
 * Sorunun küçük, çizilmiş hâli (kart kapağı, şeritler): gerçek display bileşeni değildir, yalnız temanın renklerini
 * taşır; sayfada onlarcası yan yana durabilir. Ölçüler kutunun genişliğine bağlıdır (cqw).
 */
export function QuestionScene({ colors, style, text, options }: { colors: RawColors; style: string; text: string; options: readonly string[] }): JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-theme={themeMode(colors.background)}
      data-opts={style}
      className="@container relative block aspect-video overflow-hidden rounded-[inherit] text-left shadow-[inset_0_0_0_1px_color-mix(in_srgb,currentColor_13%,transparent)]"
      style={{ background: colors.background, color: colors.text }}
    >
      <span className="flex h-full flex-col gap-[3cqw] p-[4.5cqw] font-bold">
        <span className="flex min-h-0 flex-1 items-center overflow-hidden text-[5.4cqw] leading-tight wrap-anywhere">{text}</span>
        <span className="grid grid-cols-2 gap-[2cqw]">
          {options.map((o, i) => (
            <span
              key={i}
              className="flex items-center gap-[2cqw] overflow-hidden rounded-[1.6cqw] px-[2cqw] py-[1.7cqw] text-[3.5cqw] whitespace-nowrap"
              style={{ background: colors.surface }}
            >
              <span data-opt={i} className="grid size-[5.4cqw] shrink-0 place-items-center rounded-[1.2cqw] bg-(--opt-color) text-[3.2cqw] text-(--opt-on)">
                {'ABCDEF'[i]}
              </span>
              {o === '' ? '…' : o}
            </span>
          ))}
        </span>
        <span className="h-[1.6cqw] w-[64%] rounded-pill" style={{ background: colors.primary }} />
      </span>
    </span>
  )
}

/** Temanın iki renkli noktası (zemin ve ana renk). */
export function ThemeDot({ colors }: { colors: Pick<RawColors, 'background' | 'primary'> }): JSX.Element {
  return (
    <span
      aria-hidden="true"
      className="size-3.5 shrink-0 rounded-full border-(length:--bw-1) border-edge"
      style={{ background: `linear-gradient(135deg, ${colors.background} 50%, ${colors.primary} 50%)` }}
    />
  )
}
