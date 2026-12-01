import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { ReadinessIssue } from '@/api/types'

import { studioText } from './errorText'
import { errorCls } from './ui'

/** Tek sorun/uyarı satırı: okunur etiket + nereye ait olduğu (bilgi renkle değil metinle verilir). */
function IssueRow({ issue, kind }: { issue: ReadinessIssue; kind: 'problem' | 'warning' }): JSX.Element {
  const { i18n } = useTranslation('studio')
  const label = studioText(i18n, `readiness.code.${issue.code}`, {
    defaultValue: issue.code,
    language: issue.locale !== undefined ? studioText(i18n, `locale.${issue.locale}`, { defaultValue: issue.locale }) : '',
  })
  const where = studioText(i18n, `readiness.ref.${issue.ref_type}`, { defaultValue: issue.ref_type })
  return (
    <li className="flex flex-wrap items-baseline gap-2">
      <span className={`text-xs font-bold uppercase ${kind === 'problem' ? 'text-bad' : 'text-warn'}`}>
        {studioText(i18n, kind === 'problem' ? 'readiness.problem' : 'readiness.warning')}
      </span>
      <span>{label}</span>
      <span className="text-xs text-ink-muted">({where})</span>
    </li>
  )
}

export function ReadinessList({ problems, warnings, id }: { problems: ReadinessIssue[]; warnings: ReadinessIssue[]; id?: string }): JSX.Element {
  const { t } = useTranslation('studio')
  return (
    <div id={id} className="flex flex-col gap-3">
      {problems.length === 0 && warnings.length === 0 && <p className="text-sm font-semibold text-ok">{t('readiness.ok')}</p>}
      {problems.length > 0 && (
        <div>
          <p className={errorCls}>{t('readiness.problems_title', { count: problems.length })}</p>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {problems.map((p, i) => (
              <IssueRow key={`${p.code}-${p.ref_id}-${String(i)}`} issue={p} kind="problem" />
            ))}
          </ul>
        </div>
      )}
      {warnings.length > 0 && (
        <div>
          <p className="text-sm font-semibold text-warn">{t('readiness.warnings_title', { count: warnings.length })}</p>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {warnings.map((w, i) => (
              <IssueRow key={`${w.code}-${w.ref_id}-${w.locale ?? ''}-${String(i)}`} issue={w} kind="warning" />
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
