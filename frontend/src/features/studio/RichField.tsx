import { Fragment, useLayoutEffect, useRef, type ComponentProps, type JSX } from 'react'

import { parseRich } from '@/lib/richText'

type FieldProps = ComponentProps<'input'> & ComponentProps<'textarea'>

interface RichFieldProps extends Omit<FieldProps, 'ref' | 'value' | 'className' | 'onScroll' | 'onSelect'> {
  value: string
  className: string
  multiline?: boolean
  /** Sarmalayıcının yerleşim sınıfı (örn. esnek satırda `flex-1`). */
  wrapperClassName?: string
}

/**
 * `**kalın**` / `*italik*` yazarken kutunun içinde biçimli görünür, yıldızlar soluklaşır (DESIGN §8.6).
 * Yazılan yer gerçek metin alanıdır; biçimli kopya tam üstüne çizilir. İmleç kaymasın diye harf genişliği
 * değişmemeli: kalın, ağırlıkla değil konturla; italik, tarayıcının eğdiği aynı harflerle çizilir.
 */
export function RichField({ value, className, multiline = false, wrapperClassName = '', ...rest }: RichFieldProps): JSX.Element {
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const mirror = useRef<HTMLDivElement>(null)
  const segments = parseRich(value)
  const styled = segments.some((s) => s.bold || s.italic)
  const sync = (): void => {
    if (field.current === null || mirror.current === null) return
    mirror.current.scrollTop = field.current.scrollTop
    mirror.current.scrollLeft = field.current.scrollLeft
  }
  useLayoutEffect(sync)
  // Zemin kalınken kalın kelime seçilmez: kalın varsa gövde normale iner (display ile aynı kural).
  // Yazı tipi: editör `--f-rich` yazarsa sorununki, yoksa arayüzünki.
  const box = `font-[family-name:var(--f-rich,var(--f-sans))] ${segments.some((s) => s.bold) ? 'font-normal!' : ''} ${className}`
  const common = {
    ...rest,
    value,
  }
  const fieldClass = `${box} block w-full${styled ? ' [-webkit-text-fill-color:transparent] forced-colors:[-webkit-text-fill-color:currentcolor]' : ''}`
  return (
    <div className={`relative ${wrapperClassName}`}>
      {multiline ? <textarea {...common} ref={field} onScroll={sync} onSelect={sync} className={`${fieldClass} [scrollbar-gutter:stable]`} /> : <input {...common} ref={field} onScroll={sync} onSelect={sync} className={fieldClass} type="text" />}
      {styled && (
        <div
          ref={mirror}
          aria-hidden="true"
          lang={rest.lang}
          data-rich-mirror
          className={`${box} pointer-events-none absolute inset-0 overflow-hidden border-transparent! bg-transparent! forced-colors:hidden ${
            multiline ? 'break-words whitespace-pre-wrap [scrollbar-gutter:stable]' : 'flex items-center whitespace-pre'
          }`}
        >
          <span className={multiline ? '' : 'shrink-0'}>
            {segments.map((s) => {
              if (!s.bold && !s.italic) return <Fragment key={s.at}>{s.text}</Fragment>
              const marks = <span className="text-ink-muted">{'*'.repeat((s.bold ? 2 : 0) + (s.italic ? 1 : 0))}</span>
              return (
                <Fragment key={s.at}>
                  {marks}
                  <span className={`${s.bold ? '[-webkit-text-stroke:0.045em_currentcolor] ' : ''}${s.italic ? 'italic' : ''}`}>{s.text}</span>
                  {marks}
                </Fragment>
              )
            })}
            {/* Sondaki boş satır da yer kaplasın. */}
            {'\u200b'}
          </span>
        </div>
      )}
    </div>
  )
}
