import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/Dialog'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { BetaBadge, VersionLine } from '@/components/ReleaseInfo'
import { Signature, Wordmark } from '@/components/Wordmark'
import { LandingTiles } from '@/features/landing/LandingTiles'
import { LiveDemo } from '@/features/landing/LiveDemo'
import { ShapeRain } from '@/features/landing/ShapeRain'
import '@/features/landing/landing.css'
import { btnSecondary } from '@/features/studio/ui'
import { usePageTitle } from '@/hooks/usePageTitle'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { useScreenChrome } from '@/hooks/useScreenChrome'

/** Hesap isteme (kayıt yok, hesapları platform sahibi açar) ve iletişim adresi. */
const CONTACT_EMAIL = 'sorla@msheker.dev'

/** Tanıtım videosu (video/ Remotion projesinden üretilir): dikey ekranda Reels kesimi, yatayda geniş kesim. */
function promoSrc(language: string): { src: string; portrait: boolean } {
  const lang = language.startsWith('tr') ? 'tr' : 'en'
  const portrait = typeof window.matchMedia === 'function' && window.matchMedia('(orientation: portrait)').matches
  return { src: `/tanitim/sorla-${lang}${portrait ? '-dikey' : ''}.mp4`, portrait }
}

function PromoDialog({ onClose }: { onClose: () => void }): JSX.Element {
  const { t, i18n } = useTranslation()
  const [{ src, portrait }] = useState(() => promoSrc(i18n.language))
  return (
    <Dialog title={t('landing.promo.video_title')} onClose={onClose} className={portrait ? 'max-w-md' : 'max-w-5xl'}>
      <video src={src} controls autoPlay playsInline className="max-h-[68dvh] w-full rounded-1 border-(length:--bw-2) border-edge bg-ink" />
      <button type="button" data-autofocus onClick={onClose} className={`${btnSecondary} self-end`}>
        {t('landing.promo.close')}
      </button>
    </Dialog>
  )
}

export default function LandingPage(): JSX.Element {
  useScreenChrome('home', 'system')
  const { t } = useTranslation()
  usePageTitle()
  const reducedMotion = useReducedMotion()
  const [promoOpen, setPromoOpen] = useState(false)
  // Seçim yapılana kadar sistem tercihi geçerlidir: azaltılmış harekette sahne durur, düğmesiyle başlar.
  const [pausedChoice, setPausedChoice] = useState<boolean | null>(null)
  const paused = pausedChoice ?? reducedMotion

  return (
    <div className="landing flex min-h-dvh flex-col bg-paper px-5 text-ink lg:px-7">
      <ShapeRain paused={paused} />
      <header className="flex flex-wrap items-center justify-between gap-x-2 pt-4">
        <div className="flex items-center gap-2 sm:gap-3">
          <Wordmark className="text-[2.125rem]" />
          <BetaBadge />
        </div>
        <a href={`mailto:${CONTACT_EMAIL}`} className="inline-flex min-h-11 items-center text-sm font-bold underline underline-offset-4 sm:text-md">
          {t('landing.request_account')}
        </a>
      </header>
      <main className="landing-main flex-1 py-5">
        <div className="flex flex-col gap-5">
          <h1 className="landing-title font-extrabold">{t('landing.headline')}</h1>
          <p className="max-w-[38ch] text-lg">{t('landing.description')}</p>
          <LandingTiles onWatch={() => { setPromoOpen(true); }} />
        </div>
        <LiveDemo paused={paused} onToggle={() => { setPausedChoice(!paused); }} />
        {promoOpen && <PromoDialog onClose={() => { setPromoOpen(false); }} />}
      </main>
      <footer className="landing-footer flex flex-wrap items-center justify-center gap-x-5 pb-[max(--spacing(3),var(--safe-b))] text-center lg:justify-between">
        <LanguageSwitch />
        <p className="font-mono text-sm text-ink-muted">
          {t('landing.contact')}{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className="underline underline-offset-2 hover:text-ink">
            {CONTACT_EMAIL}
          </a>
        </p>
        <Signature className="text-sm" withSource />
        <VersionLine className="text-sm" />
      </footer>
    </div>
  )
}
