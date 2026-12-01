import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'

import { isApiError } from '@/api/client'
import type { Competition, Question, Stage } from '@/api/types'

import { ConfirmInline } from './ConfirmInline'
import { moveId, optionLetter, truncate } from './contentLogic'
import { ErrorAlert } from './ErrorAlert'
import { ImportPanel } from './ImportPanel'
import { errorText } from './errorText'
import { QuestionEditor } from './QuestionEditor'
import { SectionFrame } from './SectionFrame'
import { deleteQuestion, duplicateQuestion, invalidateContent, listQuestions, listStages, reorderQuestions, studioKeys } from './studioApi'
import { resolveText } from './studioLogic'
import { btnPrimary, btnSecondary, errorCls, helpCls, inputCls, labelCls, linkCls, panelCls } from './ui'
import { useToast } from './toastContext'

/** Rota: /studio/competitions/:competitionId/questions?stage=<etap> */
export default function QuestionsPage(): JSX.Element {
  return <SectionFrame section="questions">{(c) => <QuestionsView competition={c} />}</SectionFrame>
}

function QuestionsView({ competition: c }: { competition: Competition }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const [params, setParams] = useSearchParams()
  const stagesQuery = useQuery({ queryKey: studioKeys.stages(c.id), queryFn: () => listStages(c.id), retry: false })
  const stages = stagesQuery.data ?? []
  const selected = stages.find((s) => s.id === params.get('stage')) ?? stages[0]
  const stageTitle = (s: Stage): string => resolveText(s.title, [i18n.language, c.default_locale]) || t('stage.untitled')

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
        <p className={errorCls}>{errorText(i18n, isApiError(stagesQuery.error) ? stagesQuery.error.code : 'unknown')}</p>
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
  if (selected === undefined) {
    return (
      <div className={`${panelCls} flex max-w-2xl flex-col gap-2`}>
        <p className="font-semibold">{t('question.no_stage_title')}</p>
        <p className={helpCls}>
          {t('question.no_stage_help')}{' '}
          <Link to={`/studio/competitions/${c.id}/stages`} className={linkCls}>
            {t('detail.section.stages')}
          </Link>
        </p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <label htmlFor={`${uid}-stage`} className={labelCls}>
          {t('question.stage')}
        </label>
        <select
          id={`${uid}-stage`}
          className={`${inputCls} max-w-md`}
          value={selected.id}
          onChange={(e) => {
            setParams({ stage: e.target.value }, { replace: true })
          }}
        >
          {stages.map((s, i) => (
            <option key={s.id} value={s.id}>
              {`${String(i + 1)}. ${stageTitle(s)}`}
            </option>
          ))}
        </select>
      </div>
      <QuestionList key={selected.id} competition={c} stage={selected} stages={stages} stageTitle={stageTitle} />
    </div>
  )
}

type Editing = { kind: 'new' } | { kind: 'edit'; id: string } | null

interface QuestionListProps {
  competition: Competition
  stage: Stage
  stages: Stage[]
  stageTitle: (s: Stage) => string
}

function QuestionList({ competition: c, stage, stages, stageTitle }: QuestionListProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const query = useQuery({ queryKey: studioKeys.questions(stage.id), queryFn: () => listQuestions(stage.id), retry: false })
  const [editing, setEditing] = useState<Editing>(null)
  const [announce, setAnnounce] = useState('')
  const notify = useToast()
  const focusAfter = useRef<{ id: string; dir: 'up' | 'down' } | null>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const importRef = useRef<HTMLButtonElement>(null)
  const [importing, setImporting] = useState(false)
  /** Soru başına seçilen hedef etap (başka etaba kopyalama). */
  const [copyTo, setCopyTo] = useState<Record<string, string>>({})
  const otherStages = stages.filter((x) => x.id !== stage.id)

  const prefer = [i18n.language, c.default_locale]
  const textOf = (q: Question): string => resolveText(q.text, prefer) || t('question.untitled')
  const questions = query.data ?? []
  const stageKeys = [studioKeys.questions(stage.id), studioKeys.stages(c.id)]

  const reorder = useMutation({
    mutationFn: (ids: string[]) => reorderQuestions(stage.id, ids),
    onSuccess: async (rows) => {
      qc.setQueryData(studioKeys.questions(stage.id), rows)
      await invalidateContent(qc, c.id, [])
    },
    onError: async () => {
      focusAfter.current = null
      await qc.invalidateQueries({ queryKey: studioKeys.questions(stage.id) })
    },
  })
  const duplicate = useMutation({
    mutationFn: (v: { q: Question; target?: Stage }) => duplicateQuestion(v.q.id, v.target?.id),
    onSuccess: async (_saved, v) => {
      notify(v.target === undefined ? t('question.duplicated') : t('question.copied_to', { stage: stageTitle(v.target) }))
      const keys = v.target === undefined ? stageKeys : [...stageKeys, studioKeys.questions(v.target.id)]
      await invalidateContent(qc, c.id, keys)
    },
  })
  const remove = useMutation({
    mutationFn: (q: Question) => deleteQuestion(q.id),
    onSuccess: async () => {
      notify(t('question.deleted'))
      await invalidateContent(qc, c.id, stageKeys)
    },
    // question_already_played gibi durumlarda liste sunucu gerçeğine döner.
    onError: async () => {
      await qc.invalidateQueries({ queryKey: studioKeys.questions(stage.id) })
    },
  })

  // Sıralamada düğüm taşınınca odak düşebilir; aynı satırın ilgili düğmesine geri verilir.
  useEffect(() => {
    const target = focusAfter.current
    if (target === null) return
    focusAfter.current = null
    const first = document.querySelector<HTMLButtonElement>(`[data-move="${target.id}:${target.dir}"]`)
    const other = document.querySelector<HTMLButtonElement>(`[data-move="${target.id}:${target.dir === 'up' ? 'down' : 'up'}"]`)
    const el = first !== null && !first.disabled ? first : other
    el?.focus()
  }, [query.data])

  const move = (q: Question, dir: -1 | 1): void => {
    if (reorder.isPending) return
    const next = moveId(
      questions.map((x) => x.id),
      q.id,
      dir,
    )
    if (next === null) return
    focusAfter.current = { id: q.id, dir: dir === -1 ? 'up' : 'down' }
    setAnnounce(t('question.moved', { position: next.indexOf(q.id) + 1, total: next.length }))
    reorder.mutate(next)
  }

  const closeEditor = (): void => {
    setEditing(null)
    addRef.current?.focus()
  }

  if (query.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {t('status.loading')}
      </p>
    )
  }
  if (query.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className={errorCls}>{errorText(i18n, isApiError(query.error) ? query.error.code : 'unknown')}</p>
        <button
          type="button"
          className={btnSecondary}
          onClick={() => {
            void query.refetch()
          }}
        >
          {t('status.retry')}
        </button>
      </div>
    )
  }

  const editingQuestion = editing?.kind === 'edit' ? questions.find((q) => q.id === editing.id) : undefined
  const editorOpen = editing !== null && (editing.kind === 'new' || editingQuestion !== undefined)
  const busy = reorder.isPending || duplicate.isPending || remove.isPending

  return (
    <div className="flex flex-col gap-5">
      <div aria-live="polite" className="sr-only">
        {announce}
      </div>
      <ErrorAlert error={reorder.error ?? duplicate.error ?? remove.error} />

      {questions.length === 0 ? (
        <div className={`${panelCls} flex max-w-2xl flex-col gap-2`}>
          <p className="font-semibold">{t('question.empty_title')}</p>
          <p className={helpCls}>{t('question.empty_help')}</p>
        </div>
      ) : (
        <ol className="flex max-w-3xl flex-col gap-3" aria-label={t('question.list')}>
          {questions.map((q, i) => {
            const correctIndex = [...q.options].sort((a, b) => a.position - b.position).findIndex((o) => o.is_correct)
            return (
              <li key={q.id} className={`${panelCls} flex flex-col gap-3`}>
                <div className="flex flex-wrap items-start gap-3">
                  <span className="font-mono text-lg font-bold tabular-nums" aria-hidden="true">
                    {i + 1}
                  </span>
                  <p className="min-w-0 flex-1 text-md font-semibold" title={textOf(q)}>
                    {truncate(textOf(q), 120)}
                  </p>
                  {q.played && (
                    <span className="rounded-1 border-(length:--bw-1) border-line px-2 text-xs font-bold uppercase text-ink-muted">
                      {t('question.played')}
                    </span>
                  )}
                </div>
                <p className={helpCls}>
                  {t('question.meta', {
                    time: q.time_limit_sec,
                    points: t('question.meta_points', { count: q.points }),
                    options: t('question.meta_options', { count: q.options.length }),
                  })}
                  {correctIndex >= 0 && ` · ${t('question.correct_is', { letter: optionLetter(correctIndex) })}`}
                </p>
                {q.played && <p className={helpCls}>{t('question.played_help')}</p>}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-move={`${q.id}:up`}
                    className={btnSecondary}
                    disabled={i === 0 || busy}
                    aria-label={t('question.move_up', { n: i + 1 })}
                    onClick={() => {
                      move(q, -1)
                    }}
                  >
                    <span aria-hidden="true">↑</span>
                  </button>
                  <button
                    type="button"
                    data-move={`${q.id}:down`}
                    className={btnSecondary}
                    disabled={i === questions.length - 1 || busy}
                    aria-label={t('question.move_down', { n: i + 1 })}
                    onClick={() => {
                      move(q, 1)
                    }}
                  >
                    <span aria-hidden="true">↓</span>
                  </button>
                  <button
                    type="button"
                    className={btnSecondary}
                    disabled={q.played}
                    aria-label={t('question.edit_n', { n: i + 1 })}
                    onClick={() => {
                      setEditing({ kind: 'edit', id: q.id })
                    }}
                  >
                    {t('stage.edit_action')}
                  </button>
                  <button
                    type="button"
                    className={btnSecondary}
                    disabled={busy}
                    aria-label={t('question.duplicate_n', { n: i + 1 })}
                    onClick={() => {
                      if (!duplicate.isPending) duplicate.mutate({ q })
                    }}
                  >
                    {t('question.duplicate')}
                  </button>
                  {otherStages.length > 0 && (
                    <div className="flex items-center gap-2" role="group" aria-label={t('question.copy_group', { n: i + 1 })}>
                      <select
                        className={`${inputCls} w-auto max-w-48`}
                        value={copyTo[q.id] ?? ''}
                        disabled={busy}
                        aria-label={t('question.copy_stage_n', { n: i + 1 })}
                        onChange={(e) => {
                          setCopyTo((m) => ({ ...m, [q.id]: e.target.value }))
                        }}
                      >
                        <option value="">{t('question.copy_pick')}</option>
                        {otherStages.map((o) => (
                          <option key={o.id} value={o.id}>
                            {stageTitle(o)}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className={btnSecondary}
                        disabled={busy || (copyTo[q.id] ?? '') === ''}
                        aria-label={t('question.copy_n', { n: i + 1 })}
                        onClick={() => {
                          const target = otherStages.find((o) => o.id === copyTo[q.id])
                          if (target !== undefined && !duplicate.isPending) duplicate.mutate({ q, target })
                        }}
                      >
                        {t('question.copy')}
                      </button>
                    </div>
                  )}
                  <ConfirmInline
                    label={t('stage.delete')}
                    message={t('question.delete_confirm', { n: i + 1 })}
                    confirmLabel={t('question.delete_yes')}
                    pending={remove.isPending}
                    disabled={q.played}
                    onConfirm={() => {
                      remove.mutate(q)
                    }}
                  />
                </div>
              </li>
            )
          })}
        </ol>
      )}

      {editorOpen ? (
        <QuestionEditor
          key={editing.kind === 'new' ? 'new' : editing.id}
          competition={c}
          stage={stage}
          {...(editingQuestion !== undefined ? { question: editingQuestion } : {})}
          onDone={() => {
            notify(t('question.saved'))
            closeEditor()
          }}
          onCancel={closeEditor}
        />
      ) : (
        <div className="flex flex-wrap gap-3">
          <button
            ref={addRef}
            type="button"
            className={btnPrimary}
            onClick={() => {
              setEditing({ kind: 'new' })
            }}
          >
            {t('question.add')}
          </button>
          {!importing && (
            <button
              ref={importRef}
              type="button"
              className={btnSecondary}
              onClick={() => {
                setImporting(true)
              }}
            >
              {t('import.open')}
            </button>
          )}
        </div>
      )}
      {importing && !editorOpen && (
        <ImportPanel
          competition={c}
          stage={stage}
          onClose={() => {
            setImporting(false)
            // Düğme yeniden bağlandıktan sonra odak geri verilir.
            setTimeout(() => importRef.current?.focus(), 0)
          }}
        />
      )}
    </div>
  )
}
