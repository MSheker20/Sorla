import type { JSX, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { DisplayFinding, DisplayFindingQuestion, FinalView } from '@/api/types'
import { OptionShape } from '@/components/OptionTile'
import { optionPos } from '@/components/optionPos'
import { RichText } from '@/components/RichText'
import { TeamMark } from '@/components/team/TeamMark'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { formatDecimal } from '@/lib/decimal'
import { plainText } from '@/lib/richText'

import { textTier } from './derive'
import { FitToHeight } from './FitToHeight'

/** Merak payı: önce ödülün adı görünür, sonuç bu kadar sonra damgalanır. */
const REVEAL_MS = 1800
/** En çok seçilen yanlış şık, çubuklar okunduktan sonra ayrı bir an olarak gelir. */
const WRONG_MS = 3600
/** Tek grubun seçtiği yanlış şık "herkes yanıldı" anı değildir. */
const MIN_WRONG = 2
/** Eşit gruplarda adıyla gösterilen en çok grup; fazlası "+N". */
const MAX_TEAMS = 5
/** Bundan çok şık iki sütuna geçer: altı uzun şık tek sütunda kırpılır. */
const ONE_COLUMN_MAX = 4
const QUESTION_TIER = ['text-[4.5rem]', 'text-[3.75rem]', 'text-[3.25rem]', 'text-[2.75rem]'] as const

interface FinalFindingProps {
  view: Exclude<FinalView, 'podium'>
  finding: DisplayFinding
}

/** Oyun özetinden tek bulgu, tam ekran (DESIGN §5.1.8). Host sırayla gösterir; `key` ile her bulgu yeniden kurulur. */
export function FinalFinding({ view, finding }: FinalFindingProps): JSX.Element {
  const { t, i18n } = useTranslation('display')
  const teams = finding.teams ?? []
  const seconds = new Intl.NumberFormat(i18n.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format((finding.avg_ms ?? 0) / 1000)

  return (
    <section data-testid="final-finding" data-finding={view} className="flex min-h-0 flex-1 flex-col gap-6" aria-labelledby="finding-title">
      <div className="shrink-0 text-center">
        <h1 id="finding-title" className="text-d-title leading-none font-title font-extrabold [font-stretch:118%]">
          {t(`final.${view}.title`)}
        </h1>
        <p className="mt-4 text-d-meta font-semibold text-ink-muted">{t(`final.${view}.lead`)}</p>
      </div>
      {finding.question !== undefined ? (
        <HardestQuestion question={finding.question} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-8">
          <Reveal className="flex max-w-full flex-wrap items-end justify-center gap-x-12 gap-y-6">
            {teams.slice(0, MAX_TEAMS).map((team) => (
              <div key={team.id} className="flex max-w-[60rem] min-w-0 flex-col items-center gap-4 text-center">
                <TeamMark team={team} size={teams.length === 1 ? '18rem' : '10rem'} />
                <span
                  lang={team.name.locale}
                  className={`max-w-full leading-tight font-extrabold wrap-anywhere ${teams.length === 1 ? 'text-d-question' : 'text-d-score'}`}
                >
                  {team.name.text}
                </span>
              </div>
            ))}
            {teams.length > MAX_TEAMS && (
              <span className="self-center font-mono text-d-score font-semibold">{t('podium.more', { count: teams.length - MAX_TEAMS })}</span>
            )}
          </Reveal>
          <Reveal className="text-center text-d-score font-semibold">
            {view === 'fastest' ? t('final.fastest.detail', { time: seconds }) : t('final.streak.detail', { count: finding.length ?? 0 })}
          </Reveal>
        </div>
      )}
    </section>
  )
}

function HardestQuestion({ question: q }: { question: DisplayFindingQuestion }): JSX.Element {
  const { t, i18n } = useTranslation('display')
  const wrong = q.top_wrong !== null && q.top_wrong.count >= MIN_WRONG ? q.top_wrong : null
  return (
    <>
      <FitToHeight>
        <div className="flex flex-col gap-6">
          <p lang={q.text.locale} className={`text-center leading-[1.15] font-bold wrap-anywhere ${QUESTION_TIER[textTier(plainText(q.text.text).length, [60, 120, 200])]}`}>
            <RichText text={q.text.text} />
          </p>
          <Reveal className="flex flex-col gap-3">
            {q.correct_value !== undefined && (
              <p className="text-center text-d-question font-extrabold text-ok">{formatDecimal(q.correct_value, i18n.language)}</p>
            )}
            {q.options.length > 0 && (
              <ul className={`grid list-none gap-3 p-0 ${q.options.length > ONE_COLUMN_MAX ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {q.options.map((o, i) => (
                  <li
                    key={o.label}
                    data-correct={o.correct}
                    className={`relative flex items-center gap-6 overflow-hidden rounded-2 bg-paper-2 px-6 py-3 ${o.correct ? 'border-(length:--bw-3) border-ok' : 'border-(length:--bw-2) border-line'}`}
                  >
                    <span data-opt={String(optionPos(i))} className="flex shrink-0 items-center gap-3 rounded-1 bg-opt px-4 py-2 font-mono text-d-meta leading-none font-bold text-opt-on">
                      <OptionShape index={i} size="2rem" />
                      {o.label}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span lang={o.text.locale} className="block text-d-meta leading-tight font-semibold wrap-anywhere">
                        <RichText text={o.text.text} />
                        {o.correct && <span className="ml-4 font-extrabold whitespace-nowrap text-ok">✓ {t('state.correct')}</span>}
                      </span>
                      <span aria-hidden="true" className="mt-2 block h-3 overflow-hidden rounded-1 bg-line">
                        <span
                          data-opt={String(optionPos(i))}
                          className="block h-full bg-opt"
                          style={{ width: `${String(q.teams > 0 ? Math.min(100, (o.count / q.teams) * 100) : 0)}%` }}
                        />
                      </span>
                    </span>
                    <span className="w-[10rem] shrink-0 text-right font-mono text-d-meta font-semibold tabular-nums">{t('final.teams', { count: o.count })}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-center text-d-meta font-semibold">{t('final.hardest.detail', { count: q.correct, total: q.teams })}</p>
          </Reveal>
        </div>
      </FitToHeight>
      {wrong !== null && (
        <Reveal delay={WRONG_MS} className="shrink-0 text-center text-d-score font-extrabold text-accent">
          {t('final.hardest.wrong', { count: wrong.count, option: wrong.option })}
        </Reveal>
      )}
    </>
  )
}

/** Gecikmeli damga; azaltılmış harekette beklemeden görünür (Podium ile aynı). */
function Reveal({ delay = REVEAL_MS, className, children }: { delay?: number; className: string; children: ReactNode }): JSX.Element {
  const reduced = useReducedMotion()
  return (
    <div className={`${reduced ? '' : 'd-stamp '}${className}`} style={reduced ? undefined : { animationDelay: `${String(delay)}ms` }}>
      {children}
    </div>
  )
}
