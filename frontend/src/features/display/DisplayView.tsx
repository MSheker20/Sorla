import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { DisplayState } from '@/api/types'
import { Signature, Wordmark } from '@/components/Wordmark'
import { isLanguage } from '@/i18n'

import './display.css'
import { Board } from './Board'
import { CeremonyStage } from './CeremonyStage'
import { DisplayAnnouncer } from './DisplayAnnouncer'
import { isCeremonyView } from '@/lib/ceremony'
import { useDelayedFlag } from '@/hooks/useDelayedFlag'
import { themeBackgroundUrl, themeLogoUrl, useThemeOverride } from '@/lib/theme'
import { OptionStyleContext } from '@/themes/optionShapes'
import { StyleBackdrop } from '@/themes/StyleBackdrop'

import {
  deriveView,
  expectedTeams,
  isScoreStatus,
  displayScreenOf,
  PRE_REVEAL_STATUSES,
  sortByNumber,
  sortByRank,
  stageOf,
  type ScoreStatus,
  type StageInfo,
} from './derive'
import { FinalFinding } from './FinalFinding'
import { LobbyView } from './LobbyView'
import { Aborted, HostWaitingChip, OfflineBanner } from './Notices'
import { Podium } from './Podium'
import { QuestionIntro } from './QuestionIntro'
import { QuestionStage } from './QuestionStage'
import { SlideStage } from './SlideStage'
import { PickedNames } from './TeamRows'
import { TopBar } from './TopBar'
import { useThemeSounds } from './useThemeSounds'
import { Champion } from './VersusStage'
import { collectTracks, useQuestionAudio } from './useQuestionAudio'
import { INTRO_ENTER_DELAY_MS, useQuestionIntro } from './useQuestionIntro'

interface DisplayViewProps {
  state: DisplayState
  /** Display'in kendi SSE akışı açık mı. Kopunca son durum solar ve bant çıkar (DESIGN §5.1.9). */
  connected: boolean
  /** `state`'in alındığı istemci anı: geri sayım çapası. */
  receivedAt: number
}

/** Bant, ilk bağlanma sırasındaki kısa kopukluklarda çakmasın diye bu kadar gecikmeyle çıkar. */
const OFFLINE_DELAY_MS = 1_500

/**
 * Sunucu durumunu ekrana çizen sunum bileşeni; ağ ve oturum bilgisi dışarıdan gelir.
 * Duyuru bölgesi sahnenin dışındadır: iptal ekranı ile ana ekran arasında DOM'dan kalkmaz.
 */
export function DisplayView(props: DisplayViewProps): JSX.Element {
  // Soru geçişi töreni (DESIGN §6): kart ekranı örtene dek sahne önceki durumu çizer; duyurular gecikmez.
  const { shown, intro } = useQuestionIntro(props.state)
  return (
    <OptionStyleContext value={shown.theme?.style}>
      <DisplayAnnouncer state={props.state} receivedAt={props.receivedAt} />
      <DisplayScene
        {...props}
        state={shown}
        enterDelayMs={intro?.covered === true ? INTRO_ENTER_DELAY_MS : 0}
        holdMedia={intro !== null}
      />
      {intro !== null && <QuestionIntro key={intro.sq} state={props.state} />}
    </OptionStyleContext>
  )
}

function DisplayScene({
  state,
  connected,
  receivedAt,
  enterDelayMs,
  holdMedia,
}: DisplayViewProps & { enterDelayMs: number; holdMedia: boolean }): JSX.Element {
  const { t, i18n } = useTranslation('display')
  const session = state.session
  const view = deriveView(state)
  const status = session?.status ?? ''
  const locale = session?.content_locale

  // Display dili tarayıcıdan değil oturumun `content_locale`'ından gelir (PC §10.1).
  useEffect(() => {
    if (locale !== undefined && isLanguage(locale) && i18n.language !== locale) {
      void i18n.changeLanguage(locale)
    }
  }, [locale, i18n])

  const tracks = collectTracks(state.question)
  // Soru sesi tören perdesi kalkınca başlar (perde arkasında çalmaz).
  const audio = useQuestionAudio(state.question?.sq_id, holdMedia ? '' : status, tracks, state.question?.audio?.playing === true, state.question?.audio?.track)

  // Soru öncesi sıralar: puan tablosunda sıra değişimi çipi için (render sırasında türetilen durum).
  const [baseline, setBaseline] = useState<{ key: string; ranks: Map<string, number> }>({
    key: '',
    ranks: new Map(),
  })
  if (PRE_REVEAL_STATUSES.includes(status)) {
    const key = state.teams.map((team) => `${team.id}:${String(team.rank)}`).join('|')
    if (key !== baseline.key) {
      setBaseline({ key, ranks: new Map(sortByRank(state.teams).map((team) => [team.id, team.rank])) })
    }
  }

  const offline = useDelayedFlag(!connected, OFFLINE_DELAY_MS)

  // Özel tema (DESIGN §4.2): tema içeriği değişmedikçe stil yeniden yazılmaz.
  const themeKey = JSON.stringify(state.theme ?? null)
  const [stableTheme, setStableTheme] = useState({ key: themeKey, theme: state.theme })
  if (stableTheme.key !== themeKey) setStableTheme({ key: themeKey, theme: state.theme })
  const style = useThemeOverride(stableTheme.theme)

  const sounds = useThemeSounds(state, offline, receivedAt)
  const stage = stageOf(state)

  if (view === 'aborted') {
    return (
      <>
        <div className={offline ? 'opacity-[0.55]' : undefined}>
          <Aborted />
        </div>
        {offline && <OfflineBanner />}
      </>
    )
  }

  const stageLabel = stage !== null && stage.stageCount > 1 ? t('top.stage', { ordinal: stage.ordinal, count: stage.stageCount }) : undefined
  const questionLabel =
    session !== null && view === 'question'
      ? state.tie !== undefined
        ? t(stage?.isLast === true ? 'top.tiebreak_first' : 'top.tiebreak', { round: state.tie.round })
        : t('top.question', {
          ordinal: state.question?.ordinal ?? session.ordinal,
          total: state.question?.total ?? session.total_questions,
        })
      : undefined
  const center = [stageLabel, questionLabel].filter((part) => part !== undefined).join(' · ') || undefined
  const showSoundUnlock = sounds.blocked && !(view === 'question' && audio.blocked)
  const tieTeams = sortByNumber(state.teams.filter((team) => state.tie?.team_ids.includes(team.id) === true))
  const answered = state.teams.filter((team) => team.answered === true).length
  // Lobi dışında küçük PIN çipi: geç gelenler katılım için PIN'e bakabilir (lobide büyük PIN var).
  const showPin = view !== 'lobby' && view !== 'empty'
  const progressOn = view === 'question' && state.question !== undefined && state.question.type !== 'versus'
  const showProgress = progressOn && status !== 'question_shown' && status !== 'revealed'
  const screenKind = displayScreenOf(status, stage)
  // Tema görseli yalnız lobi ve finalde zemin olur, üstüne %85 kâğıt örtü (DESIGN §5.1.1); soru/puan ekranında yok.
  const backdrop = screenKind === 'stage_intro' || screenKind === 'final' ? themeBackgroundUrl(state.theme) : null

  return (
    <main
      data-view={view}
      data-status={status}
      data-screen={screenKind}
      className="relative isolate flex h-dvh w-screen flex-col gap-6 overflow-hidden bg-paper px-(--safe-x) py-(--safe-y) text-ink"
    >
      <StyleBackdrop style={style} />
      {backdrop !== null && (
        <div
          aria-hidden="true"
          data-testid="theme-backdrop"
          className="pointer-events-none absolute inset-0 -z-10 bg-cover bg-center"
          // safeAssetUrl yalnız tırnak ve parantez içermeyen yerel yolu geçirir.
          style={{ backgroundImage: `url("${backdrop}")` }}
        >
          <div className="absolute inset-0 bg-paper opacity-85" />
        </div>
      )}
      <div className={`flex min-h-0 flex-1 flex-col gap-6 ${offline ? 'opacity-[0.55]' : ''}`}>
        <TopBar
          logoUrl={themeLogoUrl(state.theme) ?? undefined}
          center={center}
          right={
            <>
              {/* Sayaç PIN'in solunda ve yeri soru boyunca ayrılmış: süre başlarken/biterken PIN ve orta başlık kaymaz. */}
              {progressOn && (
                <span className={`font-mono text-d-meta font-semibold whitespace-nowrap tabular-nums ${showProgress ? '' : 'invisible'}`}>
                  {t('answers.count', { answered, total: expectedTeams(state.teams).length })}
                </span>
              )}
              {showPin && state.join !== undefined && (
                <span data-testid="pin-chip" className="d-chip font-mono text-d-meta whitespace-nowrap tabular-nums">
                  {t('pin_chip', { pin: state.join.pin })}
                </span>
              )}
            </>
          }
        />
        {/* Birincilik turu: eşitliği salon ilk burada görür, bu yüzden gruplar adıyla yazılır (ara etapta sonuç tablosu gösterdi). */}
        {view === 'question' && stage?.isLast === true && tieTeams.length > 0 && (
          <div data-testid="tie-teams" className="shrink-0">
            <PickedNames key={tieTeams.map((team) => team.id).join()} teams={tieTeams} />
          </div>
        )}
        {view === 'question' && (
          <QuestionStage
            state={state}
            receivedAt={receivedAt}
            audioBlocked={audio.blocked}
            onUnlockAudio={audio.unlock}
            enterDelayMs={enterDelayMs}
            holdMedia={holdMedia}
            sound={audio.now}
          />
        )}
        {view === 'slide' && state.slide !== undefined && <SlideStage slide={state.slide} />}
        {view === 'scores' && isScoreStatus(status) && (
          <ScoresView status={status} state={state} receivedAt={receivedAt} rankBefore={baseline.ranks} stage={stage} />
        )}
        {(view === 'lobby' || view === 'empty') && (
          <LobbyView state={state} empty={view === 'empty'} stage={stage} />
        )}
      </div>
      {/* Okul logosu olsa da Sorla burada sessizce durur (DESIGN §9.3): küçük boyutla; opaklık metin kontrastını düşürür. */}
      <p className="pointer-events-none absolute bottom-4 left-(--safe-x) flex items-center gap-3">
        <Wordmark className="text-base" />
        <Signature className="text-sm" />
      </p>
      {offline && <OfflineBanner />}
      {showSoundUnlock && (
        <button
          type="button"
          onClick={sounds.unlock}
          className="d-chip fixed right-(--safe-x) bottom-[1.5rem] z-(--z-overlay) cursor-pointer"
        >
          {t('audio.unlock')}
        </button>
      )}
      {session !== null && !session.host_connected && !offline && <HostWaitingChip />}
    </main>
  )
}

function ScoresView({
  status,
  state,
  receivedAt,
  rankBefore,
  stage,
}: {
  status: ScoreStatus
  state: DisplayState
  receivedAt: number
  rankBefore: ReadonlyMap<string, number>
  stage: StageInfo | null
}): JSX.Element {
  if (status === 'stage_results' && state.champion !== undefined) return <Champion question={state.champion.question} text={state.champion.text} imageUrl={state.champion.image_url} />
  if (status === 'finished' && stage?.isLast === true) {
    const view = state.final_view
    if (isCeremonyView(view)) return <CeremonyStage view={view} state={state} receivedAt={receivedAt} />
    if (view !== undefined && view !== 'podium' && state.summary !== undefined) return <FinalFinding key={view} view={view} finding={state.summary} />
    if (state.champion !== undefined) return <Champion question={state.champion.question} text={state.champion.text} imageUrl={state.champion.image_url} />
    return <Podium teams={state.teams} />
  }
  const session = state.session
  const nextUp = session === null ? null : { next: session.ordinal + 1, total: session.total_questions }
  if (session?.scores_closed === true) return <ScoresClosed nextUp={status === 'scoreboard' ? nextUp : null} />
  // key: puan tablosundan etap sonucuna geçişte satırlar yeni boya sıçramaz, tablo baştan girer.
  return <Board key={status} status={status} teams={state.teams} rankBefore={rankBefore} stage={stage} nextUp={nextUp} />
}

/** Büyük final: puan tablosu ve etap sonucunun yerine; takım ve sıra hiç çizilmez (DESIGN §5.1.6). */
function ScoresClosed({ nextUp }: { nextUp: { next: number; total: number } | null }): JSX.Element {
  const { t } = useTranslation('display')
  return (
    <section data-testid="scores-closed" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-8 text-center">
      <h1 className="d-stamp text-[7rem] leading-none font-title font-extrabold uppercase [font-stretch:118%]">{t('closed.title')}</h1>
      <p className="text-d-score font-semibold text-ink-muted">{t('closed.hint')}</p>
      {nextUp !== null ? (
        <p data-testid="next-up" className="font-mono text-d-meta font-semibold text-ink-muted">
          {nextUp.next <= nextUp.total ? t('board.next_up', nextUp) : t('board.stage_done')}
        </p>
      ) : (
        // Satırın yeri kalır: etap sonucuna geçince ortalanan yazı kaymaz.
        <p aria-hidden="true" className="font-mono text-d-meta">{'\u00a0'}</p>
      )}
    </section>
  )
}
