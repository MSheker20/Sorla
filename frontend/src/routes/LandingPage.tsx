import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { Dialog } from '@/components/Dialog'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { BetaBadge, VersionLine } from '@/components/ReleaseInfo'
import { Signature, Wordmark } from '@/components/Wordmark'

// Bağlantı düğmeleri: prototip konturu ve pul gölgesi (THEME_AUDIT K-A3/K-A4); <a> üzerinde :enabled olmadığından düz hover.
const LINK_BTN =
  'inline-flex min-h-12 items-center justify-center rounded-1 border-(length:--bw-3) border-ink px-6 text-lg font-bold transition-[box-shadow,translate] duration-(--dur-fast) ease-(--ease-out) hover:shadow-(--shadow-lift) active:translate-x-0.5 active:translate-y-0.5 active:shadow-(--shadow-press)'

/** Hesap açma (kayıt yok, hesapları platform sahibi açar) ve iletişim adresi. */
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
      <video src={src} controls autoPlay playsInline className="max-h-[68dvh] w-full rounded-1 border-(length:--bw-2) border-ink bg-ink" />
      <button type="button" data-autofocus onClick={onClose} className={`${LINK_BTN} self-end bg-paper text-ink shadow-(--shadow-stamp)`}>
        {t('landing.promo.close')}
      </button>
    </Dialog>
  )
}

export default function LandingPage(): JSX.Element {
  const { t } = useTranslation()
  const [promoOpen, setPromoOpen] = useState(false)

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <main className="mx-auto flex w-full max-w-[72ch] flex-1 flex-col justify-center gap-5 px-5 pb-9">
        <div className="flex items-start gap-3 self-start">
          <h1>
            <Wordmark className="text-[clamp(3rem,11vw,6.5rem)]" />
          </h1>
          <BetaBadge className="mt-2" />
        </div>
        <p className="text-xl font-bold">{t('landing.tagline')}</p>
        <p className="text-lg text-ink-muted">{t('landing.description')}</p>
        <nav className="mt-3 flex flex-wrap gap-4">
          <Link to="/play" className={`${LINK_BTN} bg-accent text-on-accent shadow-(--shadow-stamp)`}>
            {t('landing.play')}
          </Link>
          <Link to="/studio" className={`${LINK_BTN} bg-paper text-ink shadow-(--shadow-stamp)`}>
            {t('landing.studio')}
          </Link>
          <button type="button" onClick={() => { setPromoOpen(true); }} className={`${LINK_BTN} bg-paper text-ink shadow-(--shadow-stamp)`}>
            <span aria-hidden="true" className="mr-2">▶</span>
            {t('landing.promo.watch')}
          </button>
        </nav>
        {promoOpen && <PromoDialog onClose={() => { setPromoOpen(false); }} />}
      </main>
      <footer className="flex flex-col items-center px-5 pb-3">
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
