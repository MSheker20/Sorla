import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostTeamCard } from '@/api/types'
import { TeamMark } from '@/components/team/TeamMark'
import { QrCode } from '@/features/display/QrCode'

import { formatJoinCode } from '@/lib/joinCode'

import { cardName, joinUrl } from './cardsLogic'

/** A7 yatay kart (105×74 mm): iki kart bir A6 sayfaya sığar. Talimat TR ve EN birlikte. */
export function TeamCard({ card, origin }: { card: HostTeamCard; origin: string }): JSX.Element {
  const { i18n } = useTranslation('host')
  const tr = i18n.getFixedT('tr', 'host')
  const en = i18n.getFixedT('en', 'host')
  const host = origin.replace(/^https?:\/\//, '')
  const name = cardName(card)
  const code = formatJoinCode(card.join_code)
  return (
    <article
      data-testid="team-card"
      className="flex h-[74mm] w-[105mm] break-inside-avoid gap-[4mm] border-(length:--bw-2) border-ink bg-paper p-[5mm] text-ink print:border-ink"
    >
      <div className="flex min-w-0 flex-1 flex-col justify-between">
        <header className="flex items-center gap-[3mm]">
          <TeamMark team={{ color: card.color, shape: card.shape, fill: card.fill }} size="12mm" />
          <div className="min-w-0">
            <p className="font-mono text-sm font-bold">{tr('cards.team_no', { n: card.number })}</p>
            <h2 className="line-clamp-2 text-lg leading-tight font-bold text-balance wrap-anywhere">{name}</h2>
          </div>
        </header>
        <div>
          <p className="font-mono text-xs uppercase tracking-wide">
            {tr('cards.code_label')} / {en('cards.code_label')}
          </p>
          <p data-testid="card-code" className="font-mono text-2xl font-bold tracking-widest">
            {code}
          </p>
        </div>
        <p className="text-[2.6mm] leading-snug">
          {tr('cards.instruction', { host })}
          <br />
          {en('cards.instruction', { host })}
        </p>
      </div>
      <QrCode
        value={joinUrl(origin, card.join_code)}
        label={tr('cards.qr_label', { name })}
        className="h-[32mm] w-[32mm] shrink-0 self-center"
      />
    </article>
  )
}
