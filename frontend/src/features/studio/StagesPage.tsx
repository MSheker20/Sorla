import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { isApiError } from '@/api/client'
import type { Competition, Stage } from '@/api/types'

import { ConfirmInline } from './ConfirmInline'
import { moveId } from './contentLogic'
import { ErrorAlert } from './ErrorAlert'
import { errorText, studioText } from './errorText'
import { SectionFrame } from './SectionFrame'
import { StageForm } from './StageForm'
import { deleteStage, getScoringRules, invalidateContent, listStages, reorderStages, studioKeys } from './studioApi'
import { resolveText } from './studioLogic'
import { btnPrimary, btnSecondary, helpCls, panelCls } from './ui'
import { useToast } from './toastContext'

/** Rota: /studio/competitions/:competitionId/stages */
export default function StagesPage(): JSX.Element {
  return <SectionFrame section="stages">{(c) => <StagesView competition={c} />}</SectionFrame>
}

type Editing = { kind: 'new' } | { kind: 'edit'; id: string } | null

function StagesView({ competition: c }: { competition: Competition }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const stagesQuery = useQuery({ queryKey: studioKeys.stages(c.id), queryFn: () => listStages(c.id), retry: false })
  const rulesQuery = useQuery({ queryKey: studioKeys.scoringRules(), queryFn: getScoringRules, retry: false })
  const [editing, setEditing] = useState<Editing>(null)
  const [announce, setAnnounce] = useState('')
  const notify = useToast()
  const focusAfter = useRef<{ id: string; dir: 'up' | 'down' } | null>(null)
  const addRef = useRef<HTMLButtonElement>(null)

  const prefer = [i18n.language, c.default_locale]
  const titleOf = (s: Stage): string => resolveText(s.title, prefer) || t('stage.untitled')
  const stages = stagesQuery.data ?? []
  const live = c.status === 'live'

  const reorder = useMutation({
    mutationFn: (ids: string[]) => reorderStages(c.id, ids),
    onSuccess: async (rows) => {
      qc.setQueryData(studioKeys.stages(c.id), rows)
      await invalidateContent(qc, c.id, [])
    },
    onError: async () => {
      // order_mismatch / competition_live: ekran sunucu gerçeğine döner.
      focusAfter.current = null
      await qc.invalidateQueries({ queryKey: studioKeys.stages(c.id) })
    },
  })

  const remove = useMutation({
    mutationFn: (id: string) => deleteStage(id),
    onSuccess: async () => {
      notify(t('stage.deleted'))
      await invalidateContent(qc, c.id, [studioKeys.stages(c.id)])
    },
  })

  // Yeniden sıralamada düğüm taşınır ve odak düşebilir; odağı aynı satırın ilgili düğmesine geri ver.
  useEffect(() => {
    const target = focusAfter.current
    if (target === null) return
    focusAfter.current = null
    const first = document.querySelector<HTMLButtonElement>(`[data-move="${target.id}:${target.dir}"]`)
    const other = document.querySelector<HTMLButtonElement>(`[data-move="${target.id}:${target.dir === 'up' ? 'down' : 'up'}"]`)
    const el = first !== null && !first.disabled ? first : other
    el?.focus()
  }, [stagesQuery.data])

  const move = (s: Stage, dir: -1 | 1): void => {
    if (reorder.isPending) return
    const next = moveId(
      stages.map((x) => x.id),
      s.id,
      dir,
    )
    if (next === null) return
    focusAfter.current = { id: s.id, dir: dir === -1 ? 'up' : 'down' }
    setAnnounce(t('stage.moved', { title: titleOf(s), position: next.indexOf(s.id) + 1, total: next.length }))
    reorder.mutate(next)
  }

  const closeForm = (): void => {
    setEditing(null)
    addRef.current?.focus()
  }

  if (stagesQuery.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {t('status.loading')}
      </p>
    )
  }
  if (stagesQuery.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className="font-semibold text-bad">{errorText(i18n, isApiError(stagesQuery.error) ? stagesQuery.error.code : 'unknown')}</p>
        <button
          type="button"
          className={btnSecondary}
          onClick={() => {
            void stagesQuery.refetch()
          }}
        >
          {t('status.retry')}
        </button>
      </div>
    )
  }

  const rules = rulesQuery.data ?? []
  const editingStage = editing?.kind === 'edit' ? stages.find((s) => s.id === editing.id) : undefined

  return (
    <div className="flex flex-col gap-5">
      <div aria-live="polite" className="sr-only">
        {announce}
      </div>
      {live && <p className={helpCls}>{t('stage.live_note')}</p>}
      <ErrorAlert error={reorder.error ?? remove.error} />

      {stages.length === 0 ? (
        <div className={`${panelCls} flex max-w-2xl flex-col items-start gap-3`}>
          <p className="font-semibold">{t('stage.empty_title')}</p>
          <p className={helpCls}>{t('stage.empty_help')}</p>
        </div>
      ) : (
        <ol className="flex max-w-3xl flex-col gap-3" aria-label={t('stage.list')}>
          {stages.map((s, i) => (
            <li key={s.id} className={`${panelCls} flex flex-col gap-3`}>
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-lg font-bold tabular-nums" aria-hidden="true">
                  {i + 1}
                </span>
                <h2 className="min-w-0 flex-1 truncate text-lg font-bold" title={titleOf(s)}>
                  {titleOf(s)}
                </h2>
                <span className="inline-flex items-center rounded-1 border-(length:--bw-1) border-line px-2 text-xs font-bold uppercase text-ink-muted">
                  {studioText(i18n, `stage.status.${s.status}`)}
                </span>
              </div>
              <p className={helpCls}>
                {t('stage.counts', {
                  questions: t('stage.counts_questions', { count: s.question_count }),
                  teams: t('stage.counts_teams', { count: s.team_count }),
                })}
                {' · '}
                {s.advance_count === null
                  ? t('stage.no_advance')
                  : `${t('stage.advance_summary', { count: s.advance_count })}${s.carry_points ? ` ${t('stage.carry_summary')}` : ''}`}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-move={`${s.id}:up`}
                  className={btnSecondary}
                  disabled={live || i === 0 || reorder.isPending}
                  aria-label={t('stage.move_up', { title: titleOf(s) })}
                  onClick={() => {
                    move(s, -1)
                  }}
                >
                  <span aria-hidden="true">↑</span>
                </button>
                <button
                  type="button"
                  data-move={`${s.id}:down`}
                  className={btnSecondary}
                  disabled={live || i === stages.length - 1 || reorder.isPending}
                  aria-label={t('stage.move_down', { title: titleOf(s) })}
                  onClick={() => {
                    move(s, 1)
                  }}
                >
                  <span aria-hidden="true">↓</span>
                </button>
                <button
                  type="button"
                  className={btnSecondary}
                  aria-label={t('stage.edit_named', { title: titleOf(s) })}
                  onClick={() => {
                    setEditing({ kind: 'edit', id: s.id })
                  }}
                >
                  {t('stage.edit_action')}
                </button>
                <Link to={`/studio/competitions/${c.id}/questions?stage=${s.id}`} className={btnSecondary}>
                  {t('detail.section.questions')}
                </Link>
                <Link to={`/studio/competitions/${c.id}/teams?stage=${s.id}`} className={btnSecondary}>
                  {t('detail.section.teams')}
                </Link>
                <ConfirmInline
                  label={t('stage.delete')}
                  message={t('stage.delete_confirm', { title: titleOf(s), count: s.question_count })}
                  confirmLabel={t('stage.delete_yes')}
                  pending={remove.isPending}
                  onConfirm={() => {
                    remove.mutate(s.id)
                  }}
                />
              </div>
            </li>
          ))}
        </ol>
      )}

      {editing === null || (editing.kind === 'edit' && editingStage === undefined) ? (
        <div>
          <button
            ref={addRef}
            type="button"
            className={btnPrimary}
            onClick={() => {
              setEditing({ kind: 'new' })
            }}
          >
            {t('stage.add')}
          </button>
        </div>
      ) : (
        <StageForm
          key={editing.kind === 'new' ? 'new' : editing.id}
          competition={c}
          {...(editingStage !== undefined ? { stage: editingStage } : {})}
          scoringRules={rules}
          isLast={editing.kind === 'new' || editingStage?.id === stages[stages.length - 1]?.id}
          onDone={() => {
            notify(t('stage.saved'))
            closeForm()
          }}
          onCancel={closeForm}
        />
      )}
    </div>
  )
}
