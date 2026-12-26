import { useInfiniteQuery, type UseInfiniteQueryResult } from '@tanstack/react-query'
import { useState, type JSX } from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import type { CursorPage, RemovedQuiz, ReportedQuiz } from '@/api/types'
import { Icon } from '@/components/Icon'

import { exploreKeys, listRemoved, listReports, type ReportStatus } from './exploreApi'
import { formatDateTime } from './formatDate'
import { LoadFailed } from './LoadFailed'
import { ModerationDialog, type ModeratedQuiz, type ModerationAction } from './ModerationDialog'
import { resolveText } from './studioLogic'
import { btnDanger, btnSecondary, headingCls, helpCls, panelCls } from './ui'

export type { ModeratedQuiz }

/** İşlem düğmeleri ve pencereleri. `focusId`: işlem bitince satır listeden çıkabilir, odak bu başlığa gider. */
export function ModerationButtons({ quiz, actions, focusId }: { quiz: ModeratedQuiz; actions: readonly ModerationAction[]; focusId?: string }): JSX.Element {
  const { t } = useTranslation('studio')
  const [action, setAction] = useState<ModerationAction | null>(null)
  return (
    <>
      {actions.map((a) => (
        <button
          key={a}
          type="button"
          className={a === 'dismiss' || a === 'unlock' ? btnSecondary : btnDanger}
          aria-haspopup="dialog"
          onClick={() => {
            setAction(a)
          }}
        >
          {t(`moderation.${a}.button`)}
        </button>
      ))}
      {action !== null && (
        <ModerationDialog
          action={action}
          quiz={quiz}
          onClose={() => {
            setAction(null)
          }}
          onDone={() => {
            // Pencere kapanırken odağı açan düğmeye verir; başlık ondan sonra odaklanmalı.
            flushSync(() => {
              setAction(null)
            })
            if (focusId !== undefined) document.getElementById(focusId)?.focus()
          }}
        />
      )}
    </>
  )
}

/** Sunucunun geri çevireceği işlem sunulmaz: moderatör kendi quizinin bildirimini kapatamaz, görevlinin paylaşması kapatılamaz. */
function reportActions(r: ReportedQuiz, owner: boolean): ModerationAction[] {
  const out: ModerationAction[] = []
  if (owner || !r.mine) out.push('dismiss')
  if (!r.mine) out.push('suspend')
  if (!r.locked) out.push('remove')
  if (owner && r.confirm_title !== undefined) out.push('delete')
  return out
}

/** Bildirilen quizler. Bildirenin adını sunucu yalnız site sahibine yollar (X25). */
export function Reports({ owner }: { owner: boolean }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const [status, setStatus] = useState<ReportStatus>('open')
  const query = useInfiniteQuery({
    queryKey: exploreKeys.reports(status),
    queryFn: ({ pageParam }) => listReports(status, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    retry: false,
  })
  return (
    <section aria-labelledby="mod-reports" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="mod-reports" tabIndex={-1} className={headingCls}>
          {t('moderation.reports')}
        </h2>
        <div role="group" aria-label={t('moderation.status')} className="flex gap-1 rounded-pill bg-paper-2 p-1">
          {(['open', 'closed'] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={status === s}
              className="min-h-10 rounded-pill px-4 text-sm font-semibold hover:bg-hover aria-pressed:bg-paper aria-pressed:shadow-[0_0_0_1px_var(--c-line)]"
              onClick={() => {
                setStatus(s)
              }}
            >
              {t(`moderation.${s}`)}
            </button>
          ))}
        </div>
      </div>
      <Pages query={query} empty={t('moderation.no_reports')} labelledBy="mod-reports">
        {(r: ReportedQuiz) => {
          const title = resolveText(r.title, [i18n.language, r.default_locale]) || t('quizzes.untitled')
          const review = r.visible ? `/studio/explore/${r.quiz_id}` : r.locked && owner ? `/studio/admin/quizzes/${r.quiz_id}` : null
          return (
            <li key={r.quiz_id} className={`${panelCls} flex flex-col gap-3`}>
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <h3 className="font-bold wrap-anywhere">{title}</h3>
                  <p className="text-sm text-ink-muted wrap-anywhere">{r.account_name}</p>
                </div>
                <time dateTime={r.reports[0]?.created_at} className="text-right text-sm text-ink-muted">
                  {formatDateTime(i18n.language, r.reports[0]?.created_at)}
                </time>
              </div>
              <ul aria-label={t('moderation.reasons')} className="flex flex-col gap-1 text-sm">
                {r.reports.map((x, i) => (
                  <li key={i} className="wrap-anywhere">
                    <strong>{t(`explore.reason.${x.reason}`)}</strong>
                    {x.note !== null && x.note !== '' && `: ${x.note}`}
                    <span className="text-ink-muted">
                      {x.reporter_name !== undefined && ` · ${x.reporter_name}`}
                      {x.outcome !== null && ` · ${t(`moderation.outcome.${x.outcome}`)}`}
                    </span>
                  </li>
                ))}
              </ul>
              {r.report_count > r.reports.length && <p className={helpCls}>{t('moderation.more_reports', { shown: r.reports.length, total: r.report_count })}</p>}
              {status === 'open' && (
                <>
                  {r.share_suspended_until !== null ? (
                    <p className="text-sm font-semibold text-warn">{t('moderation.suspended', { date: formatDateTime(i18n.language, r.share_suspended_until) })}</p>
                  ) : (
                    !r.visible && <p className="text-sm font-semibold text-warn">{t(r.locked ? 'moderation.locked' : 'moderation.hidden')}</p>
                  )}
                  {r.mine && !owner && <p className={helpCls}>{t('moderation.own')}</p>}
                  <div className="flex flex-wrap gap-2">
                    {review !== null && (
                      <Link to={review} className={btnSecondary} aria-label={t('moderation.review_named', { title })}>
                        <Icon name="eye" />
                        {t('moderation.review')}
                      </Link>
                    )}
                    <ModerationButtons
                      quiz={{ id: r.quiz_id, title, account_name: r.account_name, confirm_title: r.confirm_title }}
                      focusId="mod-reports"
                      actions={reportActions(r, owner)}
                    />
                  </div>
                </>
              )}
            </li>
          )
        }}
      </Pages>
    </section>
  )
}

/** Keşfet'ten kaldırılıp kilitlenen quizler; yalnız site sahibi görür. */
export function Removed(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const query = useInfiniteQuery({
    queryKey: exploreKeys.removed(),
    queryFn: ({ pageParam }) => listRemoved(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    retry: false,
  })
  return (
    <section aria-labelledby="mod-removed" className="flex flex-col gap-4">
      <h2 id="mod-removed" tabIndex={-1} className={headingCls}>
        {t('moderation.removed')}
      </h2>
      <Pages query={query} empty={t('moderation.no_removed')} labelledBy="mod-removed">
        {(r: RemovedQuiz) => {
          const title = resolveText(r.title, [i18n.language, r.default_locale]) || t('quizzes.untitled')
          return (
            <li key={r.quiz_id} className={`${panelCls} flex flex-col gap-3`}>
              <div>
                <h3 className="font-bold wrap-anywhere">{title}</h3>
                <p className="text-sm text-ink-muted wrap-anywhere">{r.account_name}</p>
              </div>
              <p className="text-sm wrap-anywhere">
                {t('notify.reason', { reason: t(`explore.reason.${r.reason}`) })} · {formatDateTime(i18n.language, r.removed_at)}
                {r.removed_by_name !== null && ` · ${t('moderation.removed_by', { name: r.removed_by_name })}`}
              </p>
              {r.note !== null && r.note !== '' && <p className="text-sm wrap-anywhere">{t('moderation.note', { note: r.note })}</p>}
              <div className="flex flex-wrap gap-2">
                <Link to={`/studio/admin/quizzes/${r.quiz_id}`} className={btnSecondary} aria-label={t('moderation.review_named', { title })}>
                  <Icon name="eye" />
                  {t('moderation.review')}
                </Link>
                <ModerationButtons quiz={{ id: r.quiz_id, title, account_name: r.account_name, confirm_title: r.confirm_title }} focusId="mod-removed" actions={['unlock', 'delete']} />
              </div>
            </li>
          )
        }}
      </Pages>
    </section>
  )
}

/** Sayfalı liste: yükleniyor, hata, boş ve "daha fazla" hâlleri. */
function Pages<T>({ query, empty, labelledBy, children }: { query: UseInfiniteQueryResult<{ pages: CursorPage<T>[] }>; empty: string; labelledBy: string; children: (item: T) => JSX.Element }): JSX.Element {
  const { t } = useTranslation('studio')
  if (query.data === undefined) {
    if (query.isError) return <LoadFailed error={query.error} retry={() => void query.refetch()} />
    return (
      <p role="status" className="text-ink-muted">
        {t('status.loading')}
      </p>
    )
  }
  const items = query.data.pages.flatMap((p) => p.items)
  if (items.length === 0) return <p className={helpCls}>{empty}</p>
  return (
    <>
      <ul aria-labelledby={labelledBy} className="flex flex-col gap-4">
        {items.map(children)}
      </ul>
      {query.hasNextPage && (
        <div>
          <button type="button" className={btnSecondary} disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            {query.isFetchingNextPage ? t('status.loading') : t('quizzes.load_more')}
          </button>
        </div>
      )}
    </>
  )
}
