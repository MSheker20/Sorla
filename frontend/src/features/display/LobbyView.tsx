import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { DisplayState } from '@/api/types'
import { TeamMark } from '@/components/team/TeamMark'

import { sortByNumber, type StageInfo } from './derive'
import { QrCode } from './QrCode'
import { StageIntro } from './StageIntro'
import { useReducedMotion } from '@/hooks/useReducedMotion'

interface LobbyViewProps {
  state: DisplayState
  /** `session: null` = açık oturum yok: aynı yerleşim, boş yuvalar (DESIGN §5.1.9). */
  empty: boolean
  stage?: StageInfo | null
}

/** Adıyla listelenen en çok grup; fazlası pul ızgarası (DESIGN §5.1.1). */
const LOBBY_LIST_MAX = 20
const LOBBY_RECENT = 6

/** Etap girişi ve lobi (prototip DisplayLobby): solda katılım adresi, PIN ve QR; sağda grup paneli (DESIGN §5.1.1). */
export function LobbyView({ state, empty, stage = null }: LobbyViewProps): JSX.Element {
  const { t } = useTranslation('display')
  const reduced = useReducedMotion()
  const teams = sortByNumber(state.teams)
  const connected = teams.filter((team) => team.connected === true).length
  const address = `${window.location.host}/play`
  // Açık girişte sunucu QR adresini ve PIN'i verir (`/play#p=<PIN>`); hazır gruplarda grup kodları
  // gruba özeldir, display kodları almaz: QR yalnız genel katılım sayfasına gider.
  const pin = state.join?.pin ?? null
  const joinUrl = state.join?.url ?? `${window.location.origin}/play`
  // Tek etaplı oyunda (açık giriş hep tektir) etap satırları anlamsızdır: gösterilmez.
  const multiStage = stage !== null && stage.stageCount > 1
  // Çok grupta panel iki sütuna geçer: 20 grup 1080p'de taşmaz. Fazlasında adlar sığmaz: pul ızgarası ve
  // altında adlar: açık girişte son katılanlar (numara = katılım sırası), hazır gruplarda henüz bağlanmayanlar.
  const dense = teams.length > 8
  const grid = teams.length > LOBBY_LIST_MAX
  const closed = state.join_closed === true
  const waitingMode = pin === null && !closed
  const named = !grid
    ? []
    : waitingMode
      ? teams.filter((team) => team.connected !== true).slice(0, LOBBY_RECENT)
      : teams.slice(-LOBBY_RECENT).reverse()
  const waitingCount = teams.length - connected

  return (
    <section className="flex min-h-0 flex-1 gap-[4rem]" aria-labelledby="lobby-title">
      <div className="flex min-w-0 flex-1 flex-col justify-center-safe gap-8">
        {multiStage && !empty && <StageIntro stage={stage} teamCount={teams.length} />}
        <h1 id="lobby-title" className="text-d-title leading-none font-title font-extrabold [font-stretch:118%]">
          {empty ? t('lobby.empty_title') : closed ? t('lobby.closed_title') : t('lobby.title')}
        </h1>
        {empty && <p className="text-d-meta text-ink-muted">{t('lobby.empty_hint')}</p>}
        {!empty && closed && <p className="text-d-meta text-ink-muted">{t('lobby.closed_hint')}</p>}
        {!empty && !closed && (
          <>
            {pin !== null && <p className="font-mono text-d-meta font-semibold">{address}</p>}
            {/* Satır kırılmaz: QR katılım bilgisinin yanında kalır, etap başlığıyla sol sütun 67.5 rem yüksekliğe sığar (BACKLOG P2 2026-12-06). */}
            <div className="flex items-center gap-[4rem]">
              {pin !== null ? (
                <div>
                  <p className="font-mono text-d-meta text-ink-muted uppercase">{t('lobby.pin_label')}</p>
                  <p data-testid="game-pin" className="font-mono text-[9rem] leading-none font-semibold tracking-widest">
                    {pin}
                  </p>
                </div>
              ) : (
                <div className="flex min-w-0 flex-col gap-6">
                  <p className="font-mono text-d-option leading-none font-semibold [overflow-wrap:anywhere]">
                    {window.location.host}
                    <wbr />
                    /play
                  </p>
                  <div>
                    <p className="font-mono text-d-meta text-ink-muted uppercase">{t('lobby.code_label')}</p>
                    <p className="font-mono text-d-option leading-none font-semibold">
                      ABCD-EFGH <span className="d-chip align-middle text-[1.75rem]">{t('lobby.code_example')}</span>
                    </p>
                  </div>
                </div>
              )}
              {/* Sabit QR kartı (DESIGN §5.1.1): QR 20 rem; kart ≤ %30 genişlik / %45 yükseklik, ekran büyüse de oran aynı. */}
              <div
                data-testid="qr-card"
                className="flex max-h-[45vh] max-w-[30vw] shrink-0 flex-col items-center gap-3 overflow-hidden rounded-2 border-[length:var(--bw-3)] border-ink bg-paper-2 p-4 shadow-(--shadow-stamp)"
              >
                <QrCode value={joinUrl} label={t('lobby.qr_label')} className="size-[20rem]" />
              </div>
            </div>
          </>
        )}
      </div>

      {!empty && (
        <aside className="flex w-[36%] shrink-0 flex-col gap-6 self-center rounded-2 border-[length:var(--bw-2)] border-ink bg-paper-2 p-8 shadow-(--shadow-stamp)">
          <h2 className="flex items-baseline justify-between text-d-meta font-extrabold">
            {t('lobby.slots')}
            <span className="font-mono tabular-nums">{teams.length}</span>
          </h2>
          {grid ? (
            <>
              <ul data-testid="lobby-grid" className="flex list-none flex-wrap gap-2 p-0" aria-label={t('lobby.slots')}>
                {teams.map((team) => {
                  const on = team.connected === true
                  return (
                    <li
                      key={`${team.id}-${String(on)}`}
                      data-connected={on ? 'true' : 'false'}
                      className={on ? (reduced ? '' : 'd-stamp') : 'opacity-40'}
                    >
                      <TeamMark team={team} size="2.25rem" label={team.name.text} />
                    </li>
                  )
                })}
              </ul>
              {named.length > 0 && (
                <div>
                  <h3 className="font-mono text-d-meta text-ink-muted">
                    {waitingMode ? t('lobby.waiting', { count: waitingCount }) : t('lobby.recent')}
                  </h3>
                  <ul className="grid list-none grid-cols-2 gap-x-6 gap-y-2 p-0">
                    {named.map((team) => (
                      <li key={team.id} className="flex min-w-0 items-center gap-3">
                        <TeamMark team={team} size="2.25rem" />
                        <span className="min-w-0 truncate text-[2rem] font-bold">{team.name.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <ul className={`grid list-none gap-x-6 gap-y-4 p-0 ${dense ? 'grid-cols-2' : ''}`} aria-label={t('lobby.slots')}>
              {teams.map((team) => {
                const on = team.connected === true
                return (
                  <li
                    key={`${team.id}-${String(on)}`}
                    data-connected={on ? 'true' : 'false'}
                    className={`flex min-w-0 items-center gap-4 ${on ? (reduced ? '' : 'd-stamp') : ''}`}
                  >
                    {/* Bekleyen grup: işaret soluk, ad okunur kalır (metne opaklık verilmez; WCAG 1.4.3 kontrastı). */}
                    <span className={`shrink-0 ${on ? '' : 'opacity-40'}`}>
                      <TeamMark team={team} size={dense ? '2.25rem' : '3rem'} />
                    </span>
                    <span className={`min-w-0 truncate font-bold ${on ? '' : 'text-ink-muted'} ${dense ? 'text-[2rem]' : 'text-d-meta'}`}>
                      {team.name.text}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
          <p className="font-mono text-d-meta font-semibold tabular-nums">{t('lobby.connected', { connected, count: teams.length })}</p>
        </aside>
      )}
    </section>
  )
}
