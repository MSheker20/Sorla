import { useQuery } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { getHostPublic, hostLogout, isApiError } from '@/api/client'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { LiveAnnouncer } from '@/components/LiveAnnouncer'
import { useHostState } from '@/hooks/useLiveState'

import { useHostAnnouncement } from './announce'
import { DisplayKeys } from './DisplayKeys'
import { errorText } from './errorText'
import { hostKeys } from './hostApi'
import { hasLiveSession, isTerminalStatus, resolveTitle } from './hostLogic'
import { SessionView } from './SessionView'
import { StageStart } from './StageStart'
import { useHostRunner } from './useHostRunner'
import { btnSecondary } from './ui'

/** Oturum açıkken host paneli: durum canlı çekilir (SSE `changed` → yeniden çek). */
export function HostPanel({ competitionId }: { competitionId: string }): JSX.Element {
  const { t, i18n } = useTranslation('host')
  const live = useHostState()
  const runner = useHostRunner()
  const info = useQuery({
    queryKey: hostKeys.publicInfo(competitionId),
    queryFn: () => getHostPublic(competitionId),
    retry: false,
  })
  const state = live.data
  const announced = useHostAnnouncement(state, live.receivedAt)
  const locales = [i18n.language, 'tr', 'en']
  const title = info.data ? resolveTitle(info.data.title, locales) : ''
  const session = state?.session ?? null
  const live_ = hasLiveSession(state)

  let body: JSX.Element
  if (state === undefined) {
    body =
      live.error !== null ? (
        <p role="alert" className="text-bad">
          {errorText(i18n, isApiError(live.error) ? live.error.code : 'unknown')}
        </p>
      ) : (
        <p role="status" className="text-ink-muted">
          {t('status.loading')}
        </p>
      )
  } else if (live_) {
    body = (
      <SessionView
        key={`${session?.id ?? ''}:${session?.status ?? ''}`}
        state={state}
        receivedAt={live.receivedAt}
        locales={locales}
        runner={runner}
        connected={live.connected}
      />
    )
  } else {
    const last = session !== null && isTerminalStatus(session.status) ? session.status : null
    body = <StageStart runner={runner} connected={live.connected} locales={locales} lastStatus={last} />
  }

  const notice = runner.notice
  const a = announced.announcement
  let announcedText = ''
  if (a?.kind === 'state') announcedText = t('announce.state', { state: t(`state.${announcedStateKey(a.status)}`) })
  else if (a?.kind === 'remaining') announcedText = t('announce.remaining', { count: a.seconds })
  else if (a?.kind === 'time_up') announcedText = t('announce.time_up')
  return (
    <div className="min-h-dvh bg-paper text-ink">
      <LiveAnnouncer message={announcedText} nonce={announced.nonce} />
      <a
        href="#host-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-(--z-overlay) focus:bg-paper focus:p-3"
      >
        {t('skip_to_main')}
      </a>
      <header className="flex flex-wrap items-center gap-4 border-b border-line px-5 py-3">
        <span className="font-mono text-sm font-bold">Sorla</span>
        <h1 className="min-w-0 flex-1 truncate text-lg font-bold">{title !== '' ? title : t('title')}</h1>
        {live_ && state?.question !== undefined && (
          <span className="font-mono text-sm text-ink-muted">
            {t('question.ordinal', { n: state.question.ordinal, total: state.question.total })}
          </span>
        )}
        <span role="status" className="font-mono text-sm" data-connected={live.connected}>
          {live.connected ? t('connection.online') : t('connection.reconnecting')}
        </span>
        <Link to={`/host/${encodeURIComponent(competitionId)}/cards`} className={btnSecondary}>
          {t('cards.link')}
        </Link>
        <LanguageSwitch />
        <button
          type="button"
          className={btnSecondary}
          onClick={() => {
            void hostLogout()
          }}
        >
          {t('logout')}
        </button>
      </header>
      <main id="host-main" tabIndex={-1} className="mx-auto flex max-w-[90rem] flex-col gap-4 p-5">
        {notice !== null && (
          <div role="alert" className="flex items-center gap-3 rounded-1 border-(length:--bw-2) border-bad p-3 font-semibold">
            <span className="min-w-0 flex-1">
              {notice.kind === 'conflict' ? t('notice.conflict') : errorText(i18n, notice.code)}
            </span>
            <button type="button" className={btnSecondary} onClick={runner.dismiss}>
              {t('notice.dismiss')}
            </button>
          </div>
        )}
        {body}
        <DisplayKeys />
        {session?.last_transition != null && live_ && (
          <p className="font-mono text-sm text-ink-muted">
            {t('log.last', { action: session.last_transition.action, actor: session.last_transition.actor_type ?? '' })}
          </p>
        )}
      </main>
    </div>
  )
}

const STATE_KEYS = ['question_shown', 'answering', 'paused', 'locked', 'revealed', 'scoreboard', 'stage_results'] as const
function announcedStateKey(status: string): (typeof STATE_KEYS)[number] {
  return STATE_KEYS.find((k) => k === status) ?? 'question_shown'
}
