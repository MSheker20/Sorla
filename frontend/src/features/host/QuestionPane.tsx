import { useQueryClient } from '@tanstack/react-query'
import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { liveKeys } from '@/api/queryKeys'
import type { HostNext, HostQuestion, HostState } from '@/api/types'
import { optionPos } from '@/components/optionPos'
import { RichText } from '@/components/RichText'
import { formatDecimal } from '@/lib/decimal'

import { hostSetJoinClosed } from './hostApi'
import { optionsHidden, pickText } from './hostLogic'
import { SlidePreview } from './SlidePreview'
import type { HostRunner } from './useHostRunner'
import { btnSecondary } from './ui'
import { VersusPane } from './VersusPane'
import { AudioControl } from './AudioControl'
import { VideoControl } from './VideoControl'
import { ZoomControl } from './ZoomControl'

interface PaneProps {
  state: HostState
  locales: readonly string[]
  runner: HostRunner
  connected: boolean
}

/** Sol bölge: lobide PIN, soruda sorunun kendisi ve dağılım, altta yalnız host'un gördüğü sıradaki içerik. */
export function QuestionPane({ state, locales, runner, connected }: PaneProps): JSX.Element {
  const { t } = useTranslation('host')
  const status = state.session?.status ?? ''
  const question = status === 'slide_shown' ? undefined : state.question
  const next = state.next_question
  return (
    <>
      {status === 'lobby' && <LobbyInfo state={state} runner={runner} connected={connected} />}
      {status === 'slide_shown' && (
        <div className="flex flex-col gap-3">
          <SlidePreview slide={state.slide} current locales={locales} />
          <DisplayControls state={state} runner={runner} connected={connected} />
        </div>
      )}
      {question?.versus !== undefined && <VersusPane state={state} question={question} versus={question.versus} locales={locales} runner={runner} connected={connected} />}
      {question !== undefined && question.versus === undefined && (
        <CurrentQuestion key={question.sq_id} state={state} question={question} locales={locales} runner={runner} connected={connected} />
      )}
      {(next !== undefined || state.next_slide !== undefined) && (
        <aside aria-label={t('next.label')} className="mt-auto flex flex-col gap-3 border-t-(length:--bw-2) border-dashed border-line pt-4">
          <SlidePreview slide={state.next_slide} locales={locales} />
          {next !== undefined && <NextQuestion next={next} locales={locales} />}
        </aside>
      )}
    </>
  )
}

function LobbyInfo({ state, runner, connected }: Omit<PaneProps, 'locales'>): JSX.Element {
  const { t } = useTranslation('host')
  const pin = state.game.pin
  const off = !state.display_connected
  const closed = state.game.join_closed
  return (
    <section aria-label={t('state.lobby')} className="flex flex-col gap-1">
      {pin !== undefined && (
        <>
          <span className="text-sm text-ink-muted">{t('lobby.pin_label')}</span>
          <span data-testid="game-pin" className="flex gap-[0.25em] font-mono text-[4rem] leading-tight font-semibold tracking-wide max-lg:text-[3rem]">
            <span>{pin.slice(0, 3)}</span>
            <span>{pin.slice(3)}</span>
          </span>
        </>
      )}
      <p role="status" className={off || closed ? 'font-semibold text-warn' : 'text-ink-muted'}>
        {closed ? t('lobby.join_closed') : pin !== undefined ? t(off ? 'lobby.display_off' : 'lobby.display_on') : t(off ? 'lobby.display_off_teams' : 'lobby.display_on_teams')}
      </p>
      {pin !== undefined && <JoinToggle state={state} runner={runner} connected={connected} />}
    </section>
  )
}

/** Açık girişte yeni grup katılımını kapatır/açar; katılmış gruplar etkilenmez (PC §3.6). */
export function JoinToggle({ state, runner, connected }: Omit<PaneProps, 'locales'>): JSX.Element {
  const { t } = useTranslation('host')
  const qc = useQueryClient()
  const closed = state.game.join_closed
  return (
    <button
      type="button"
      className={`${btnSecondary} mt-2 self-start`}
      disabled={!connected || runner.pending !== null}
      onClick={() => {
        void runner.run('join-toggle', async () => {
          await hostSetJoinClosed(!closed)
          await qc.invalidateQueries({ queryKey: liveKeys.host() })
        })
      }}
    >
      {t(closed ? 'lobby.open_join' : 'lobby.close_join')}
    </button>
  )
}

function DisplayControls({ state, runner, connected }: Omit<PaneProps, 'locales'>): JSX.Element {
  return (
    <>
      <VideoControl state={state} runner={runner} connected={connected} />
      <AudioControl state={state} runner={runner} connected={connected} />
      <ZoomControl state={state} runner={runner} connected={connected} />
    </>
  )
}

function CurrentQuestion({ state, question, locales, runner, connected }: PaneProps & { question: HostQuestion }): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const [peek, setPeek] = useState(false)
  const revealed = question.status === 'revealed'
  const showCorrect = peek || revealed
  const passage = pickText(question.passage, locales)
  const explanation = pickText(question.explanation, locales)
  const counted = Object.values(state.option_counts).reduce((a, b) => a + b, 0)
  const mode = question.answer_mode === 'host' || question.answer_mode === 'both' ? question.answer_mode : 'players'

  return (
    <article aria-label={t('question.label')} className="flex flex-col gap-4">
      <p className="text-sm text-ink-muted">
        {t(`question.type.${question.type}`)} · {t('question.points', { count: question.points })} · {t(`question.mode.${mode}`)}
      </p>
      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 flex-[1_1_17.5rem]">
          <h2 className="text-[1.625rem] leading-tight font-bold text-pretty max-lg:text-xl">
            <RichText text={pickText(question.text, locales)} />
          </h2>
          {passage !== '' && (
            <p className="mt-2 max-w-[62ch] whitespace-pre-line text-ink-muted">
              <RichText text={passage} />
            </p>
          )}
        </div>
        {question.image_url !== undefined && question.image_url !== '' && (
          <img src={question.image_url} alt={t('question.image')} className="max-h-40 w-[11.25rem] shrink-0 rounded-1 object-contain" />
        )}
      </div>
      {question.options.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(max(16.25rem,40%),100%),1fr))] gap-2">
          {question.options.map((opt, i) => {
            const correct = showCorrect && opt.is_correct
            const n = state.option_counts[opt.id] ?? 0
            return (
              <li
                key={opt.id}
                data-opt={optionPos(i)}
                data-correct={correct ? 'true' : undefined}
                className={`relative flex min-h-12 items-center gap-3 overflow-hidden rounded-1 border-(length:--bw-2) px-3 py-2 ${correct ? 'border-ok' : 'border-line'}`}
              >
                <span className="grid size-[1.75rem] shrink-0 place-items-center rounded-1 bg-opt font-mono text-sm font-semibold text-opt-on">{opt.label}</span>
                <span className="min-w-0 flex-1 font-semibold">
                  <RichText text={pickText(opt.text, locales)} />
                </span>
                {correct && <span className="shrink-0 font-bold text-ok">✓ {t('question.correct')}</span>}
                {state.session?.status !== 'question_shown' && (
                  <>
                    <span className="shrink-0 font-mono font-semibold" aria-label={t('question.option_count', { count: n })}>
                      {n}
                    </span>
                    <span aria-hidden="true" className="absolute bottom-0 left-0 h-1 bg-opt" style={{ width: `${String(counted > 0 ? (n / counted) * 100 : 0)}%` }} />
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {showCorrect && (question.type === 'numeric' || explanation !== '') && (
        <div className="flex flex-col gap-1">
          {question.type === 'numeric' && question.correct_value !== undefined && (
            <p className="text-lg font-bold text-ok">{t('question.correct_value', { value: formatDecimal(question.correct_value, i18n.language) })}</p>
          )}
          {explanation !== '' && (
            <p className="max-w-[62ch]">
              <strong>{t('question.explanation')}</strong> <RichText text={explanation} />
            </p>
          )}
        </div>
      )}
      {optionsHidden(state) && (
        <p role="status" className="text-ink-muted">
          {t('question.options_hidden')}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!revealed && (
          <button
            type="button"
            aria-pressed={peek}
            className={btnSecondary}
            onClick={() => {
              setPeek((v) => !v)
            }}
          >
            {t(peek ? 'question.hide_correct' : 'question.show_correct')}
          </button>
        )}
        <DisplayControls state={state} runner={runner} connected={connected} />
      </div>
    </article>
  )
}

function NextQuestion({ next, locales }: { next: HostNext; locales: readonly string[] }): JSX.Element {
  const { t } = useTranslation('host')
  return (
    <div className="flex flex-col gap-1" data-testid="next-question">
      <p className="text-sm text-ink-muted">{t('next.question', { type: t(`question.type.${next.type}`) })}</p>
      <p className="text-lg font-bold text-pretty">
        <RichText text={pickText(next.text, locales)} />
      </p>
      {next.options.length > 0 && (
        <p className="flex flex-wrap gap-x-5 text-ink-muted">
          {next.options.map((o) => (
            <span key={o.id}>
              {o.label}) <RichText text={pickText(o.text, locales)} />
            </span>
          ))}
        </p>
      )}
      {next.type === 'numeric' && <p className="text-ink-muted">{t('next.numeric')}</p>}
      {next.entry_count !== undefined && <p className="text-ink-muted">{t('versus.next_info', { entries: next.entry_count, matches: next.entry_count - 1 })}</p>}
    </div>
  )
}
