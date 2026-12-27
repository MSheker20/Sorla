import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { usePageTitle } from '@/hooks/usePageTitle'
import { useScreenChrome } from '@/hooks/useScreenChrome'

import { JoinForm } from './JoinForm'
import { StudioBack } from './StudioBack'

interface JoinScreenProps {
  /** `#c=` ile gelen grup kodu: katılım otomatik denenir (hazır gruplar). */
  initialCode?: string | null
  /** `#p=` ile gelen oyun PIN'i: doğrulanır ve ad adımına geçilir (açık giriş). */
  initialPin?: string | null
  /** Oturum cihazdan düşürüldü (revoked/401): açıklayıcı not gösterilir. */
  revoked?: boolean
  /** Katılım başarılı olunca (token oturuma yazıldıktan sonra). */
  onJoined?: () => void
}

/** Katılım sayfası (DESIGN §5.3): uygulama görünümündedir; oyunun teması ilk soruyla gelir. */
export function JoinScreen({ revoked = false, ...form }: JoinScreenProps): JSX.Element {
  const { t } = useTranslation('play')
  useScreenChrome('home', 'system')
  usePageTitle(t('title'))
  return (
    <JoinForm {...form}>
      {(body, waitingName) => (
        <main className="mx-auto flex min-h-dvh w-full max-w-[37.5rem] flex-col justify-center overflow-x-clip gap-5 bg-paper px-4 py-6 text-ink">
          <h1 className="text-2xl font-extrabold">{waitingName ?? t('title')}</h1>
          {revoked && waitingName === null && (
            <div role="status" className="rounded-1 border-(length:--bw-2) border-warn bg-paper-2 p-3">
              <p className="font-bold">{t('revoked.title')}</p>
              <p>{t('revoked.body')}</p>
            </div>
          )}
          {body}
          <StudioBack className="self-center" />
        </main>
      )}
    </JoinForm>
  )
}
