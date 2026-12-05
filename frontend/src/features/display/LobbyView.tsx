import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { DisplayState } from '@/api/types'
import { TeamMark } from '@/components/team/TeamMark'

import { sortByNumber, type StageInfo } from './derive'
import { QrCode } from './QrCode'
import { StageIntro } from './StageIntro'
import { useReducedMotion } from './useReducedMotion'

interface LobbyViewProps {
  state: DisplayState
  /** `session: null` = açık oturum yok: aynı yerleşim, boş yuvalar (DESIGN §5.1.9). */
  empty: boolean
  stage?: StageInfo | null
  logoUrl?: string
}

/** Etap girişi ve lobi: katılım adresi, biçim örneği ve grup yuvaları (DESIGN §5.1.1). */
export function LobbyView({ state, empty, stage = null, logoUrl }: LobbyViewProps): JSX.Element {
  const { t } = useTranslation('display')
  const reduced = useReducedMotion()
  const teams = sortByNumber(state.teams)
  const connected = teams.filter((team) => team.connected === true).length
  const address = `${window.location.host}/play`
  // Açık girişte sunucu QR adresini ve PIN'i verir (`/play#p=<PIN>`); hazır gruplarda grup kodları
  // gruba özeldir, display kodları almaz: QR yalnız genel katılım sayfasına gider.
  const pin = state.join?.pin ?? null
  const joinUrl = state.join?.url ?? `${window.location.origin}/play`
  // Çok grupta yuvalar küçülür: 20 grup iki satıra sığar, alt bilgi güvenli alandan taşmaz.
  const dense = teams.length > 12

  return (
    <section className="flex min-h-0 flex-1 flex-col justify-center-safe gap-6" aria-labelledby="lobby-title">
      <div>
        {stage !== null && !empty && (
          <div className="mb-4">
            <StageIntro stage={stage} teamCount={teams.length} logoUrl={logoUrl} />
          </div>
        )}
        <h1 id="lobby-title" className="text-d-title leading-none font-extrabold [font-stretch:118%]">
          {empty ? t('lobby.empty_title') : t('lobby.title')}
        </h1>
        {empty && <p className="mt-4 text-d-meta text-ink-muted">{t('lobby.empty_hint')}</p>}
      </div>

      {!empty && (
        <div className="flex flex-wrap items-end gap-x-[6rem] gap-y-6">
          {pin !== null ? (
            <div>
              <p className="font-mono text-d-meta text-ink-muted uppercase">{t('lobby.pin_label')}</p>
              <p data-testid="game-pin" className="font-mono text-[9rem] leading-none font-semibold tracking-widest">
                {pin}
              </p>
            </div>
          ) : (
            <p className="font-mono text-[5rem] leading-none font-semibold break-all">{address}</p>
          )}
          {/* Sabit QR kartı (DESIGN §5.1.1): QR 20 rem; kart ≤ %30 genişlik / %45 yükseklik, ekran büyüse de oran aynı. */}
          <div
            data-testid="qr-card"
            className="flex max-h-[45vh] max-w-[30vw] shrink-0 flex-col items-center gap-3 overflow-hidden rounded-2 border-[length:var(--bw-2)] border-ink bg-paper-2 p-4"
          >
            <QrCode value={joinUrl} label={t('lobby.qr_label')} className="size-[20rem]" />
            <p className="font-mono text-[2rem] leading-none break-all">{address}</p>
          </div>
          {pin === null && (
            <div>
              <p className="font-mono text-d-meta text-ink-muted uppercase">{t('lobby.code_label')}</p>
              <p className="font-mono text-[4rem] leading-none font-semibold">
                ABCD-EFGH <span className="d-chip align-middle text-[1.75rem]">{t('lobby.code_example')}</span>
              </p>
            </div>
          )}
        </div>
      )}

      <ul className="flex list-none flex-wrap gap-3 p-0" aria-label={t('lobby.slots')}>
        {teams.map((team) => {
          const on = team.connected === true
          return (
            <li
              key={`${team.id}-${String(on)}`}
              data-connected={on ? 'true' : 'false'}
              className={`${on ? (reduced ? 'd-slot-filled' : 'd-slot-filled d-stamp') : 'd-slot'} flex ${dense ? 'size-[4.5rem]' : 'size-[7rem]'} items-center justify-center`}
            >
              {on && <TeamMark team={team} size={dense ? '3.5rem' : '5rem'} label={team.name.text} />}
            </li>
          )
        })}
      </ul>
      {!empty && (
        <p className="font-mono text-d-meta font-semibold tabular-nums">
          {t('lobby.connected', { connected, count: teams.length })}
        </p>
      )}
    </section>
  )
}
