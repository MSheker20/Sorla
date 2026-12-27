import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { TeamMark } from '@/components/team/TeamMark'
import { QrCode } from '@/features/display/QrCode'
import { formatJoinCode } from '@/lib/joinCode'

import { joinUrl, siteHost, type JoinCard } from './cardsLogic'

/**
 * 95×67 birimlik kart; birim `--u` değişkenidir (küçük baskıda 1 mm, büyükte 2 mm). Talimat TR ve EN birlikte.
 * İndirilen görsel ve PDF aynı yerleşimi `renderJoinCard.ts` içinde çizer; biri değişirse öteki de değişir.
 */
export function TeamCard({ card, origin }: { card: JoinCard; origin: string }): JSX.Element {
  const { i18n } = useTranslation('host')
  const tr = i18n.getFixedT('tr', 'host')
  const en = i18n.getFixedT('en', 'host')
  const host = siteHost(origin)
  return (
    <article
      data-testid="team-card"
      data-theme="paper"
      data-sheet
      className="flex h-[calc(var(--u)*67)] w-[calc(var(--u)*95)] break-inside-avoid flex-col justify-between border-[calc(var(--u)*0.3)] border-ink bg-paper p-[calc(var(--u)*4)] text-ink"
    >
      <header className="flex h-[calc(var(--u)*16)] items-center gap-[calc(var(--u)*3)]">
        <TeamMark team={{ color: card.color, shape: card.shape, fill: card.fill }} size="calc(var(--u) * 13)" />
        <div className="min-w-0">
          <p className="font-mono text-[calc(var(--u)*3)] leading-tight font-bold">{tr('cards.team_no', { n: card.number })}</p>
          <h2 className="line-clamp-2 text-[calc(var(--u)*5.4)] leading-[1.1] font-bold text-balance wrap-anywhere">{card.name}</h2>
        </div>
      </header>
      <div className="flex items-center justify-between">
        <div className="flex h-[calc(var(--u)*38)] w-[calc(var(--u)*46)] flex-col justify-between">
          <div>
            <p className="font-mono text-[calc(var(--u)*2.6)] leading-tight">
              {tr('cards.code_label')} / {en('cards.code_label')}
            </p>
            <p data-testid="card-code" className="font-mono text-[calc(var(--u)*8)] leading-[1.2] font-bold whitespace-nowrap">
              {formatJoinCode(card.joinCode)}
            </p>
          </div>
          <div className="flex flex-col gap-[calc(var(--u)*1)] text-[calc(var(--u)*2.5)] leading-[1.25]">
            <p>{tr('cards.instruction', { host })}</p>
            <p lang="en">{en('cards.instruction', { host })}</p>
          </div>
        </div>
        <QrCode value={joinUrl(origin, card.joinCode)} label={tr('cards.qr_label', { name: card.name })} className="size-[calc(var(--u)*39)] shrink-0" />
      </div>
    </article>
  )
}
