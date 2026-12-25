import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { Dialog } from '@/components/Dialog'
import { Icon } from '@/components/Icon'

import { GUIDE_STEPS } from './guideSteps'
import { btnPrimary, btnSecondary, headingCls, helpCls } from './ui'

const RING_GAP = 6

/** İlk giriş rehberi: altta duran kısa pencere ve sayfadaki gerçek öğenin çevresinde halka. */
export function StudioGuide({ onClose }: { onClose: () => void }): JSX.Element | null {
  const { t } = useTranslation('studio')
  const [index, setIndex] = useState(0)
  const ring = useRef<HTMLDivElement>(null)
  const primary = useRef<HTMLButtonElement>(null)
  const step = GUIDE_STEPS[index]

  useEffect(() => {
    const box = ring.current
    const panel = box?.closest('[role="dialog"]')
    if (!box || !panel || step === undefined) return undefined
    const find = (): Element | undefined => step.targets.flatMap((s) => [...document.querySelectorAll(s)]).find((el) => el.getBoundingClientRect().width > 0)
    let scrolledTo: Element | undefined
    let frame = 0
    // Her karede ölçülür: sayfa geç yüklenir, kayar ya da menü genişlerse halka öğeyi izler.
    const place = (): void => {
      frame = requestAnimationFrame(place)
      const target = find()
      if (target !== undefined && scrolledTo === undefined) {
        scrolledTo = target
        if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'center' })
      }
      const r = target?.getBoundingClientRect()
      const p = panel.getBoundingClientRect()
      // Pencerenin altında kalan öğeye halka çizilmez.
      const covered = r !== undefined && r.right > p.left && r.left < p.right && r.bottom > p.top && r.top < p.bottom
      box.hidden = r === undefined || covered
      if (r === undefined) return
      box.style.left = `${String(r.left - RING_GAP)}px`
      box.style.top = `${String(r.top - RING_GAP)}px`
      box.style.width = `${String(r.width + 2 * RING_GAP)}px`
      box.style.height = `${String(r.height + 2 * RING_GAP)}px`
    }
    place()
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [step])

  if (step === undefined) return null
  const last = index === GUIDE_STEPS.length - 1
  return (
    <Dialog title={t('guide.title')} onClose={onClose} className="max-w-lg self-end">
      <div ref={ring} hidden aria-hidden="true" data-testid="guide-ring" className="pointer-events-none fixed rounded-pill border-4 border-accent shadow-[0_0_0_3px_var(--c-paper)]" />
      <div aria-live="polite" aria-atomic="true" className="flex flex-col gap-2">
        <p className={helpCls}>{t('guide.progress', { n: index + 1, total: GUIDE_STEPS.length })}</p>
        <h3 className={`${headingCls} flex items-center gap-2.5`}>
          <Icon name={step.icon} className="size-5.5 text-accent" />
          {t(`guide.steps.${step.key}.title`)}
        </h3>
        <p>{t(`guide.steps.${step.key}.text`)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {!last && (
          <button type="button" className={`${btnSecondary} border-transparent`} onClick={onClose}>
            {t('guide.skip')}
          </button>
        )}
        <span className="flex-1" />
        {index > 0 && (
          <button
            type="button"
            className={btnSecondary}
            onClick={() => {
              setIndex(index - 1)
              // İlk adımda bu düğme kalkar; odak pencerede kalsın.
              primary.current?.focus()
            }}
          >
            {t('guide.back')}
          </button>
        )}
        <button
          ref={primary}
          type="button"
          data-autofocus
          className={last ? btnSecondary : btnPrimary}
          onClick={() => {
            if (last) onClose()
            else setIndex(index + 1)
          }}
        >
          {t(last ? 'guide.finish' : 'guide.next')}
        </button>
        {last && (
          <Link to="/studio/demo" className={btnPrimary} onClick={onClose}>
            {t('guide.open_demo')}
          </Link>
        )}
      </div>
    </Dialog>
  )
}
