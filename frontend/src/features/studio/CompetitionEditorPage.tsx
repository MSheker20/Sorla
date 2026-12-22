import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router'

import { isApiError } from '@/api/client'
import type { QuizListItem } from '@/api/types'
import { Icon } from '@/components/Icon'

import {
  competitionKeys,
  deleteCompetition,
  getCompetition,
  getCompetitionStages,
  patchCompetition,
  putCompetitionStages,
  toCompetitionPayload,
  valuesFromCompetition,
  type Competition,
  type CompetitionStage,
} from './competitionApi'
import { CompetitionPlay } from './CompetitionPlay'
import { errorText } from './errorText'
import { LocalizedFields } from './LocalizedFields'
import { PageHeader } from './PageHeader'
import { QuizForm } from './QuizForm'
import { SectionTabs } from './SectionTabs'
import { TeamsSection } from './TeamsPage'
import { checkStagePlan, emptyRow, MAX_STAGES, moveRow, rowFromStage, toStageInputs, type StageRow } from './stageLogic'
import { listQuizzes, studioKeys } from './studioApi'
import { MAX_TITLE, resolveText } from './studioLogic'
import { btnDanger, btnIcon, btnPrimary, btnSecondary, errorCls, headingCls, helpCls, inputCls, labelCls, panelCls } from './ui'

/** Hesabın tüm quiz'leri (etap seçici için); sayfa sayfa toplanır. */
async function listAllQuizzes(): Promise<QuizListItem[]> {
  const out: QuizListItem[] = []
  let cursor: string | null = null
  do {
    const page = await listQuizzes({ cursor, limit: 100 })
    out.push(...page.items)
    cursor = page.next_cursor
  } while (cursor !== null)
  return out
}

/** Rota: /studio/competitions/:competitionId — genel ayarlar, etap planı, silme (DESIGN §5.4). */
export default function CompetitionEditorPage(): JSX.Element {
  const { competitionId = '' } = useParams()
  const { t, i18n } = useTranslation('studio')
  const comp = useQuery({ queryKey: competitionKeys.detail(competitionId), queryFn: () => getCompetition(competitionId), retry: false })
  const stages = useQuery({ queryKey: competitionKeys.stages(competitionId), queryFn: () => getCompetitionStages(competitionId), retry: false })

  if (comp.isPending || stages.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {t('status.loading')}
      </p>
    )
  }
  if (comp.isError || stages.isError) {
    const err = comp.error ?? stages.error
    return (
      <p role="alert" className="font-semibold text-bad">
        {errorText(i18n, isApiError(err) ? err.code : 'unknown')}
      </p>
    )
  }
  const c = comp.data
  const title = resolveText(c.title, [i18n.language, c.default_locale]) || t('competitions.untitled')
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <PageHeader title={title} sub={t('competitions.stages', { count: stages.data.length })} back="/studio/competitions" backLabel={t('competitions.back')} morph={`competition-${c.id}`}>
        <Link to={`/studio/competitions/${c.id}/games`} className={btnIcon} aria-label={t('quizzes.history')} title={t('quizzes.history')}>
          <Icon name="history" />
        </Link>
        <CompetitionPlay competition={c} />
      </PageHeader>
      <SectionTabs
        label={t('competitions.sections')}
        tabs={[
          {
            id: 'genel',
            label: t('competitions.general'),
            content: (
              <>
                <GeneralSection competition={c} />
                <DeleteSection competition={c} />
              </>
            ),
          },
          { id: 'etaplar', label: t('competitions.stages_heading'), content: <StagesSection competition={c} stages={stages.data} /> },
          { id: 'esitlik', label: t('competitions.tiebreak_heading'), content: <TiebreakSection competition={c} /> },
          {
            id: 'gruplar',
            label: t('competitions.teams_heading'),
            content: (
              <section aria-labelledby="competition-teams" className={`${panelCls} flex flex-col gap-4`}>
                <h2 id="competition-teams" className="sr-only">
                  {t('competitions.teams_heading')}
                </h2>
                <TeamsSection owner={c} />
              </section>
            ),
          },
        ]}
      />
    </div>
  )
}

function GeneralSection({ competition: c }: { competition: Competition }): JSX.Element {
  const { t } = useTranslation('studio')
  const qc = useQueryClient()
  return (
    <section aria-labelledby="competition-general" className={`${panelCls} flex flex-col gap-4`}>
      <h2 id="competition-general" className={headingCls}>
        {t('competitions.general')}
      </h2>
      <QuizForm
        key={c.id}
        initial={valuesFromCompetition(c)}
        collapseExtras
        submitLabel={t('detail.save')}
        successText={t('detail.saved')}
        onSubmit={async (values) => {
          const res = await patchCompetition(c.id, toCompetitionPayload(values))
          qc.setQueryData(competitionKeys.detail(c.id), res)
          await qc.invalidateQueries({ queryKey: competitionKeys.all() })
        }}
      />
    </section>
  )
}

/** Eşitlik havuzu (PC §3.14): seçilen quiz'in soruları oyun açılırken eşitlik turu için kopyalanır. */
function TiebreakSection({ competition: c }: { competition: Competition }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const quizzes = useQuery({ queryKey: [...studioKeys.quizzes(), 'all'], queryFn: listAllQuizzes, retry: false })
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [pending, setPending] = useState(false)

  const onChange = async (value: string): Promise<void> => {
    setPending(true)
    setError(null)
    setSaved(false)
    try {
      const res = await patchCompetition(c.id, { tiebreak_quiz_id: value === '' ? null : value })
      qc.setQueryData(competitionKeys.detail(c.id), res)
      setSaved(true)
    } catch (err) {
      setError(isApiError(err) ? err.code : 'unknown')
    } finally {
      setPending(false)
    }
  }

  return (
    <section aria-labelledby="competition-tiebreak" className={`${panelCls} flex flex-col gap-3`}>
      <h2 id="competition-tiebreak" className={headingCls}>
        {t('competitions.tiebreak_heading')}
      </h2>
      <p className={helpCls}>{t('competitions.tiebreak_help')}</p>
      <label htmlFor="competition-tiebreak-quiz" className={labelCls}>
        {t('competitions.tiebreak_quiz')}
      </label>
      <select
        id="competition-tiebreak-quiz"
        className={inputCls}
        value={c.tiebreak_quiz_id ?? ''}
        disabled={pending || quizzes.isPending}
        onChange={(e) => {
          void onChange(e.target.value)
        }}
      >
        <option value="">{t('competitions.tiebreak_none')}</option>
        {(quizzes.data ?? []).map((q) => (
          <option key={q.id} value={q.id}>
            {resolveText(q.title, [i18n.language, 'tr', 'en']) || t('quizzes.untitled')} ({t('quizzes.questions', { count: q.question_count })})
          </option>
        ))}
      </select>
      <p role="status" className={helpCls}>
        {saved ? t('detail.saved') : ''}
      </p>
      {error !== null && (
        <p role="alert" className={errorCls}>
          {errorText(i18n, error)}
        </p>
      )}
    </section>
  )
}

function StagesSection({ competition: c, stages }: { competition: Competition; stages: CompetitionStage[] }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const quizzes = useQuery({ queryKey: [...studioKeys.quizzes(), 'all'], queryFn: listAllQuizzes, retry: false })
  const [rows, setRows] = useState<StageRow[]>(() => stages.map(rowFromStage))
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [pending, setPending] = useState(false)

  const counts = Object.fromEntries((quizzes.data ?? []).map((q) => [q.id, q.question_count]))
  const check = checkStagePlan(rows, counts)
  const hasErrors = Object.keys(check.errors).length > 0
  const quizTitle = (q: QuizListItem): string => resolveText(q.title, [i18n.language, 'tr', 'en']) || t('quizzes.untitled')

  const update = (i: number, patch: Partial<StageRow>): void => {
    setSaved(false)
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  }

  const onSave = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (hasErrors || pending) return
    setPending(true)
    setError(null)
    try {
      const res = await putCompetitionStages(c.id, toStageInputs(rows))
      qc.setQueryData(competitionKeys.stages(c.id), res)
      await qc.invalidateQueries({ queryKey: competitionKeys.all() })
      setSaved(true)
    } catch (err) {
      setError(isApiError(err) ? err.code : 'unknown')
    } finally {
      setPending(false)
    }
  }

  return (
    <section aria-labelledby="competition-stages" className={`${panelCls} flex flex-col gap-4`}>
      <h2 id="competition-stages" className={headingCls}>
        {t('competitions.stages_heading')}
      </h2>
      <p className={helpCls}>{t('competitions.snapshot_note')}</p>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          void onSave(e)
        }}
      >
        <ol className="flex flex-col gap-3">
          {rows.map((row, i) => {
            const last = i === rows.length - 1
            const rowErr = check.errors[row.key]
            const id = `stage-${row.key}`
            return (
              <li key={row.key} className="flex flex-col gap-3 rounded-2 border-(length:--bw-1) border-line bg-paper p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold">{t('competitions.stage_n', { n: i + 1 })}</h3>
                  <div className="flex gap-2">
                    <button type="button" className={btnIcon} disabled={i === 0} aria-label={t('competitions.move_up', { n: i + 1 })} onClick={() => { setRows((p) => moveRow(p, i, i - 1)) }}>
                      <Icon name="arrow-up" />
                    </button>
                    <button type="button" className={btnIcon} disabled={last} aria-label={t('competitions.move_down', { n: i + 1 })} onClick={() => { setRows((p) => moveRow(p, i, i + 1)) }}>
                      <Icon name="arrow-down" />
                    </button>
                    <button type="button" className={`${btnIcon} text-bad!`} aria-label={t('competitions.remove_stage', { n: i + 1 })} onClick={() => { setRows((p) => p.filter((_, j) => j !== i)) }}>
                      <Icon name="x" />
                    </button>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${id}-quiz`} className={labelCls}>
                      {t('competitions.stage_quiz')}
                    </label>
                    <select id={`${id}-quiz`} className={inputCls} value={row.quizId} aria-invalid={rowErr === 'quiz_required'} onChange={(e) => { update(i, { quizId: e.target.value }) }}>
                      <option value="">{t('competitions.stage_quiz_pick')}</option>
                      {(quizzes.data ?? []).map((q) => (
                        <option key={q.id} value={q.id}>
                          {quizTitle(q)} ({t('quizzes.questions', { count: q.question_count })})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${id}-count`} className={labelCls}>
                      {t('competitions.stage_count')}
                    </label>
                    <input id={`${id}-count`} className={inputCls} inputMode="numeric" value={row.questionCount} placeholder={t('competitions.stage_count_rest')} aria-describedby={`${id}-taken`} onChange={(e) => { update(i, { questionCount: e.target.value }) }} />
                    <p id={`${id}-taken`} className={helpCls}>
                      {check.taken[row.key] !== undefined ? t('competitions.stage_takes', { count: check.taken[row.key] }) : ''}
                    </p>
                  </div>
                  {!last && (
                    <div className="flex flex-col gap-1">
                      <label htmlFor={`${id}-advance`} className={labelCls}>
                        {t('competitions.stage_advance')}
                      </label>
                      <input id={`${id}-advance`} className={inputCls} inputMode="numeric" value={row.advanceCount} placeholder={t('competitions.stage_advance_all')} onChange={(e) => { update(i, { advanceCount: e.target.value }) }} />
                    </div>
                  )}
                  {!last && row.advanceCount.trim() !== '' && (
                    <label className="flex items-center gap-2 self-end text-sm font-bold">
                      <input type="checkbox" checked={row.carryPoints} onChange={(e) => { update(i, { carryPoints: e.target.checked }) }} />
                      {t('competitions.stage_carry')}
                    </label>
                  )}
                </div>
                <LocalizedFields
                  labelKey="competitions.stage_title_in"
                  locales={c.content_locales}
                  defaultLocale={c.default_locale}
                  values={row.title}
                  onChange={(title) => { update(i, { title }) }}
                  max={MAX_TITLE}
                  errorPrefix={`${id}-title`}
                  errors={{}}
                />
                {rowErr !== undefined && (
                  <p role="alert" className={errorCls}>
                    {t(`competitions.err_${rowErr}`)}
                  </p>
                )}
              </li>
            )
          })}
        </ol>
        {rows.length === 0 && <p className={helpCls}>{t('competitions.no_stages')}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnSecondary} disabled={rows.length >= MAX_STAGES} onClick={() => { setSaved(false); setRows((p) => [...p, emptyRow()]) }}>
            <Icon name="plus" className="size-4.5" />
            {t('competitions.add_stage')}
          </button>
          <button type="submit" className={btnPrimary} disabled={hasErrors || pending}>
            {t('competitions.save_stages')}
          </button>
        </div>
        <div aria-live="polite">
          {error !== null && (
            <p role="alert" className={errorCls}>
              {errorText(i18n, error)}
            </p>
          )}
          {saved && <p className="text-sm font-semibold">{t('detail.saved')}</p>}
        </div>
      </form>
    </section>
  )
}

function DeleteSection({ competition: c }: { competition: Competition }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const busy = useRef(false)
  const expected = (c.title[c.default_locale] ?? '').trim()
  const ok = expected !== '' && text.trim() === expected && c.open_game_id === null

  const onDelete = async (e: SyntheticEvent): Promise<void> => {
    e.preventDefault()
    if (!ok || busy.current) return
    busy.current = true
    setError(null)
    try {
      await deleteCompetition(c.id, text.trim())
      qc.removeQueries({ queryKey: competitionKeys.detail(c.id) })
      await qc.invalidateQueries({ queryKey: competitionKeys.all() })
      void navigate('/studio/competitions', { replace: true })
    } catch (err) {
      setError(isApiError(err) ? err.code : 'unknown')
    } finally {
      busy.current = false
    }
  }

  return (
    <section aria-labelledby="competition-danger" className="flex flex-col gap-3 rounded-2 border-(length:--bw-1) border-bad p-5">
      <h2 id="competition-danger" className={`${headingCls} text-bad`}>
        {t('competitions.delete_title')}
      </h2>
      <form className="flex flex-col gap-2" onSubmit={(e) => { void onDelete(e) }}>
        {c.open_game_id !== null && <p className={helpCls}>{t('danger.delete_open_game')}</p>}
        <label htmlFor="competition-delete-confirm" className={labelCls}>
          {t('danger.delete_label', { title: expected })}
        </label>
        <input id="competition-delete-confirm" className={inputCls} autoComplete="off" value={text} disabled={c.open_game_id !== null} onChange={(e) => { setText(e.target.value) }} />
        {error !== null && (
          <p role="alert" className={errorCls}>
            {errorText(i18n, error)}
          </p>
        )}
        <div>
          <button type="submit" className={btnDanger} disabled={!ok}>
            {t('danger.delete_submit')}
          </button>
        </div>
      </form>
    </section>
  )
}
