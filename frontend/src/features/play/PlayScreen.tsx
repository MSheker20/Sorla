import type { JSX, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { playLeave } from '@/api/client'
import { clearSession } from '@/api/session'
import type { PlayState } from '@/api/types'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { LiveAnnouncer } from '@/components/LiveAnnouncer'
import { TeamBadge } from '@/components/team/TeamBadge'
import { teamColorProps } from '@/components/team/hues'
import { TeamMark } from '@/components/team/TeamMark'
import { playCard } from '@/features/share/cardSpec'
import { ShareCardButton } from '@/features/share/ShareCardButton'
import { currentLanguage } from '@/i18n'
import { themeLogoUrl } from '@/lib/theme'

import { QUESTION_STATUSES, usePlayAnnouncement } from './announce'
import { ExitButton } from './ExitButton'
import { QuestionPanel } from './QuestionPanel'
import { findOwnRow, isLastStage, isVoteOnly } from './own'
import { RankCard, StandingsList } from './Standings'
import { StudioBack } from './StudioBack'
import { TeamSummary } from './TeamSummary'

interface PlayScreenProps {
  state: PlayState
  /** Cihazın kendi SSE akışı koptu (kısa bir gecikmeden sonra). */
  offline: boolean
  /** Durumun alındığı istemci zamanı (useCountdown çapası). */
  receivedAt: number
}


/** Görsel mesaj; canlı bölge değildir (konuşmayı tek bölge olan LiveAnnouncer yapar). */
function Message({ title, children }: { title: string; children?: ReactNode }): JSX.Element {
  return (
    <section className="flex flex-col gap-4">
      <p className="border-ink bg-paper-2 p-4 text-xl font-bold" style={{ borderWidth: 'var(--bw-2)' }}>
        {title}
      </p>
      {children}
    </section>
  )
}

/** Oyun bitti ya da iptal edildi: cihaz oturumu bırakılır, sayfa katılım ekranına döner (başka oyuna girmek için). */
function LeaveButton(): JSX.Element {
  const { t } = useTranslation('play')
  return (
    <>
      <button
        type="button"
        className="min-h-[3.5rem] rounded-2 border-ink bg-accent px-4 text-lg font-bold text-on-accent shadow-(--shadow-stamp) active:translate-x-0.5 active:translate-y-0.5 active:shadow-(--shadow-press)"
        style={{ borderWidth: 'var(--bw-3)' }}
        onClick={() => {
          // Oyun bitti: sunucuya ulaşılamasa da yerel oturum kapanır.
          void playLeave().catch(() => {
            clearSession('play')
          })
        }}
      >
        {t('leave')}
      </button>
      <StudioBack big />
    </>
  )
}

/** Durağan damga halkası: bekleme ekranlarında (animasyonsuz). */
function WaitingMark({ state }: { state: PlayState }): JSX.Element {
  return (
    <div className="flex justify-center py-5" aria-hidden="true">
      <TeamMark team={{ ...state.team, fill: 'ring' }} size="5rem" />
    </div>
  )
}

/** Büyük finalin birincisi: ekran grubun kendi rengini alır; yazı kâğıt üstünde kalır (kontrast grup renginden bağımsız). */
function Won({ state }: { state: PlayState }): JSX.Element {
  const { t } = useTranslation('play')
  return (
    <section {...teamColorProps(state.team.color)} data-testid="won" className="flex min-h-[50dvh] flex-col justify-center rounded-2 bg-group p-5">
      <div className="flex flex-col items-center gap-4 rounded-2 bg-paper p-5 text-center">
        <TeamMark team={state.team} size="7rem" />
        <p className="text-2xl font-extrabold whitespace-nowrap">{t('closed.won')}</p>
        <p className="max-w-full text-xl font-bold wrap-anywhere">{state.team.name.text}</p>
      </div>
    </section>
  )
}

/** Duyuru bölgesi ayrı yaprak bileşendir: geri sayım (250 ms) yalnız bunu yeniden çizer, ekranın tamamını değil. */
function PlayAnnouncer({ state, receivedAt }: { state: PlayState; receivedAt: number }): JSX.Element {
  const { t } = useTranslation('play')
  const announced = usePlayAnnouncement(state, receivedAt)
  return (
    <LiveAnnouncer
      message={announced.announcement === null ? '' : t(announced.announcement.key, announced.announcement.options ?? {})}
      nonce={announced.nonce}
    />
  )
}

/** Oturum durumuna göre play ekranı (DESIGN §5.3). Saf görünüm: veri `usePlayState` ile üst bileşenden gelir. */
export function PlayScreen({ state, offline, receivedAt }: PlayScreenProps): JSX.Element {
  const { t, i18n } = useTranslation('play')
  const { t: tc } = useTranslation('common')
  const session = state.session
  const status = session?.status ?? null
  const total = findOwnRow(state)?.total
  const logoUrl = themeLogoUrl(state.theme)
  const isFinalStage = isLastStage(state)
  // Büyük final: puan ve sıra sunucudan gelmez; oyun bitince birinci ekranda açılana dek sürer.
  const closed = session?.scores_closed === true
  // Eşitlik turunda eşit kümede olmayan grup izler (PC §4.7); sunucu zaten cevabı reddeder.
  const tie = state.tie
  const watching = tie !== undefined && !tie.team_ids.includes(state.team.id)

  const voteOnly = isVoteOnly(state)
  const card = status === 'finished' && !voteOnly ? playCard(tc, currentLanguage(i18n), state) : null

  // Oyun bitince dönüş, "Başka oyuna katıl"ın altındaki büyük düğmededir.
  const over = status === 'aborted' || (status === 'finished' && !closed && (voteOnly || isFinalStage))

  const stepKey = status !== null && QUESTION_STATUSES.has(status) ? `q:${state.question?.sq_id ?? ''}` : status

  let body: JSX.Element
  if (session === null || status === null || status === 'lobby') {
    body = (
      <section className="flex flex-col gap-4">
        <p className="rounded-2 border-(length:--bw-2) border-edge card-fade p-5 text-xl font-bold">
          {t(session === null ? 'waiting.no_session' : 'waiting.lobby')}
        </p>
        <WaitingMark state={state} />
      </section>
    )
  } else if (status === 'aborted') {
    body = (
      <Message title={t('aborted.title')}>
        <LeaveButton />
      </Message>
    )
  } else if (status === 'slide_shown' || (status === 'stage_results' && voteOnly) || (status === 'finished' && closed)) {
    body = (
      <Message title={t('waiting.slide')}>
        <WaitingMark state={state} />
      </Message>
    )
  } else if (closed && (status === 'scoreboard' || status === 'stage_results')) {
    body = (
      <Message title={t('closed.title')}>
        <p className="text-sm text-ink-muted">{t('closed.hint')}</p>
      </Message>
    )
  } else if (status === 'scoreboard') {
    body = (
      <>
        <Message title={t('waiting.scoreboard')} />
        <RankCard state={state} />
        <StandingsList state={state} />
      </>
    )
  } else if (status === 'stage_results') {
    body = (
      <>
        <Message title={t(state.stage?.stage_count === 1 ? 'stage.game_results_title' : 'stage.results_title')}>
          <p className="text-sm text-ink-muted">{t(tie !== undefined && !watching ? 'stage.tie_pending' : 'stage.not_final')}</p>
        </Message>
        <RankCard state={state} />
        <StandingsList state={state} />
      </>
    )
  } else if (status === 'finished' && voteOnly) {
    body = (
      <Message title={t('stage.competition_finished')}>
        <LeaveButton />
      </Message>
    )
  } else if (status === 'finished') {
    body = (
      <>
        {state.won === true ? <Won state={state} /> : <Message title={isFinalStage ? t('stage.competition_finished') : t('stage.finished_title')} />}
        <RankCard state={state} />
        <StandingsList state={state} />
        {state.summary !== undefined && <TeamSummary state={state} summary={state.summary} />}
        {card !== null && <ShareCardButton spec={card} theme={state.theme} />}
        {isFinalStage && <LeaveButton />}
      </>
    )
  } else if (session.players_disabled === true) {
    body = (
      <>
        <Message title={t('disabled.title')} />
        <RankCard state={state} />
      </>
    )
  } else if (QUESTION_STATUSES.has(status) && tie !== undefined && watching) {
    body = (
      <Message title={t(isFinalStage ? 'tiebreak.first_watching' : 'tiebreak.watching', { round: tie.round })}>
        <p className="text-sm text-ink-muted">{t('tiebreak.watching_hint')}</p>
      </Message>
    )
  } else if (QUESTION_STATUSES.has(status) && state.question !== undefined) {
    body = (
      <QuestionPanel
        // Oylamada sonuç gösterilince panel yenilenir: yeniden oylamada bu cihazın eski oyu kalmaz.
        key={state.question.versus === undefined ? state.question.sq_id : `${state.question.versus.match_id}:${String(status === 'revealed')}`}
        state={state}
        question={state.question}
        status={status}
        receivedAt={receivedAt}
        offline={offline}
      />
    )
  } else {
    body = (
      <Message title={t('waiting.lobby')}>
        <WaitingMark state={state} />
      </Message>
    )
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[37.5rem] flex-col bg-paper text-ink short:max-w-none">
      <PlayAnnouncer state={state} receivedAt={receivedAt} />
      <div className="sticky top-0 z-(--z-sticky) bg-paper">
        {/* Üst kenara değen öğe hep başlıktır: iOS durum çubuğunun rengini oradan alır, araya giren şerit rengi dondurur. */}
        <header
          className="flex items-center justify-between gap-3 px-4 py-2 short:px-(--short-px)"
          style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
        >
          <TeamBadge
            className="text-lg font-bold"
            markSize="2.5rem"
            team={state.team}
            name={state.team.name.text}
          />
          {logoUrl !== null && <img src={logoUrl} alt="" className="h-8 w-auto max-w-[30%] shrink object-contain" />}
          {total !== undefined && (
            <p className="shrink-0 font-mono text-xl font-bold tabular-nums">
              {total}
              <span className="sr-only">{` ${t('identity.points')}`}</span>
            </p>
          )}
        </header>
        {offline && (
          <p role="alert" className="bg-warn px-4 py-2 text-sm font-bold text-on-status">
            {t('connection.lost')}
          </p>
        )}
        {!offline && session !== null && !session.host_connected && (
          <p
            role="status"
            className="border-warn bg-paper-2 px-4 py-1 text-sm"
            style={{ borderBottomWidth: 'var(--bw-2)' }}
          >
            {t('connection.host_waiting')}
          </p>
        )}
      </div>
      <main
        className="flex flex-1 flex-col gap-4 overflow-x-clip px-4 short:gap-2 short:px-(--short-px)"
        style={{ paddingBottom: '1.5rem' }}
      >
        <h1 className="sr-only">{t('title')}</h1>
        {state.stage !== undefined && state.stage.stage_count > 1 && state.stage.name.text !== '' && (
          <p className="pt-1 font-mono text-sm text-ink-muted short:hidden" data-testid="stage-name" lang={state.stage.name.locale}>
            {t('stage.name', { name: state.stage.name.text })}
          </p>
        )}
        {/* Anahtar aynı soruda sabittir: durum değişince QuestionPanel (gönderilen cevap) sökülmez. */}
        <div key={stepKey} className="page-step flex flex-1 flex-col gap-4">
          {body}
        </div>
      </main>
      {/* Dil seçici şıklardan sonra gelir: odak ve okuma sırasında şıklar önce (play'de ana iş cevaptır). */}
      <footer className="flex flex-wrap items-center justify-center gap-x-4 px-4" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
        {!over && <StudioBack />}
        <LanguageSwitch />
        {/* Sonuçlar ekrandayken çıkış yok: grup, sıralama kesinleşmeden yanlışlıkla düşmesin. */}
        {status !== 'stage_results' && status !== 'finished' && status !== 'aborted' && <ExitButton state={state} />}
      </footer>
    </div>
  )
}
