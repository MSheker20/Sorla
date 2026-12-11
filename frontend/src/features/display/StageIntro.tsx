import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { StageInfo } from './derive'
import { useReducedMotion } from '@/hooks/useReducedMotion'

interface StageIntroProps {
  stage: StageInfo
  teamCount: number
  logoUrl?: string
}

/**
 * Etap girişi: etap numarası/adı, grup sayısı, geçiş kuralı özeti (DESIGN §5.1.1, §5.1.8).
 * Host "soruyu göster" diyene dek lobide kalır. Azaltılmış harekette yaprak çevirme yok: anında kesme.
 */
export function StageIntro({ stage, teamCount, logoUrl }: StageIntroProps): JSX.Element {
  const { t } = useTranslation('display')
  const reduced = useReducedMotion()
  const rule = stage.isLast
    ? t('stage.last')
    : stage.advanceCount !== null
      ? t('board.advance_rule', { count: stage.advanceCount })
      : null
  return (
    <div
      key={stage.ordinal}
      data-testid="stage-intro"
      data-reduced={reduced ? 'true' : 'false'}
      className={reduced ? undefined : 'd-stage-turn'}
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        {logoUrl !== undefined && <img src={logoUrl} alt="" className="h-[7rem] max-w-[24rem] object-contain" />}
        <p className="font-mono text-[4rem] leading-none font-semibold text-accent-2 uppercase">
          {t('stage.label', { ordinal: stage.ordinal })}
          {stage.name !== '' && <span className="ml-6 text-ink normal-case">{stage.name}</span>}
        </p>
        {stage.stageCount > 0 && <span className="d-chip">{t('stage.total', { count: stage.stageCount })}</span>}
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 font-mono text-d-meta font-semibold text-ink-muted">
        <span>{t('stage.teams', { count: teamCount })}</span>
        {rule !== null && <span data-testid="stage-rule">{rule}</span>}
        {stage.ordinal > 1 && <span>{stage.carryIn ? t('stage.carry') : t('stage.fresh')}</span>}
      </p>
    </div>
  )
}
