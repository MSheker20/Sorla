import { useQuery } from '@tanstack/react-query'
import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router'

import { saveBlob } from '@/api/client'
import { cardMessage, chunk, type JoinCard, type PerPage } from '@/features/cards/cardsLogic'
import { TeamCard } from '@/features/cards/TeamCard'
import { fileSlug } from '@/features/share/cardSpec'
import { canShareFile, shareOrSave } from '@/features/share/shareCard'

import { competitionKeys, getCompetition, listCompetitionTeams } from './competitionApi'
import { DownloadButton } from './DownloadButton'
import { LoadFailed } from './LoadFailed'
import { PageHeader } from './PageHeader'
import { resolveText } from './studioLogic'
import { btnPrimary, btnSecondary, choiceCls, labelCls, radioCls } from './ui'

const loadRenderer = () => import('@/features/cards/renderJoinCard')

/** Kenar boşluğu sayfanın içindedir: `@page` boşluğu sıfırken tarayıcı kenara adres ve tarih basmaz. */
const PAGE_CSS = '@page { size: A4 portrait; margin: 0 }'

/** Rota: /studio/competitions/:competitionId/teams/cards — yazdırılan, indirilen ve gönderilen grup kartları. */
export default function TeamCardsPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const { competitionId: quizId = '' } = useParams()
  const [perPage, setPerPage] = useState<PerPage>(8)
  const quizQ = useQuery({ queryKey: competitionKeys.detail(quizId), queryFn: () => getCompetition(quizId), retry: false })
  const teamsQ = useQuery({ queryKey: competitionKeys.teams(quizId), queryFn: () => listCompetitionTeams(quizId), retry: false })
  const prefer = [i18n.language, quizQ.data?.default_locale ?? 'tr']
  const cards: JoinCard[] = (teamsQ.data ?? []).map((x, i) => ({
    id: x.id,
    number: i + 1,
    name: resolveText(x.name, prefer) || t('team.unnamed'),
    color: x.color,
    shape: x.shape,
    fill: x.fill,
    joinCode: x.join_code,
  }))
  const err = teamsQ.error ?? quizQ.error
  const origin = window.location.origin
  const saveAll = (blob: Blob, ext: string): void => {
    const title = fileSlug(resolveText(quizQ.data?.title ?? {}, prefer))
    saveBlob(blob, `sorla-${title === '' ? '' : `${title}-`}${fileSlug(t('team.cards_title'))}.${ext}`)
  }

  // Çizici önceden iner: Safari paylaşma menüsünü yalnız dokunuştan kısa süre sonra açar.
  useEffect(() => {
    loadRenderer().catch(() => undefined)
  }, [])

  return (
    <div className="flex flex-col gap-4 print:block">
      <style>{PAGE_CSS}</style>
      <PageHeader title={t('team.cards_title')} back={`/studio/competitions/${quizId}?bolum=gruplar`} backLabel={t('team.cards_back')}>
        <button
          type="button"
          className={btnPrimary}
          disabled={cards.length === 0}
          onClick={() => {
            window.print()
          }}
        >
          {t('team.cards_print')}
        </button>
      </PageHeader>
      <p className="text-sm text-ink-muted print:hidden">{t('team.cards_hint')}</p>
      {teamsQ.isPending && (
        <p role="status" className="text-ink-muted print:hidden">
          {t('status.loading')}
        </p>
      )}
      {err !== null && (
        <div className="print:hidden">
          <LoadFailed
            error={err}
            retry={() => {
              if (teamsQ.isError) void teamsQ.refetch()
              if (quizQ.isError) void quizQ.refetch()
            }}
          />
        </div>
      )}
      {cards.length > 0 && (
        <div className="flex flex-wrap items-end gap-3 print:hidden">
          <fieldset className="flex flex-wrap gap-3">
            <legend className={`mb-2 ${labelCls}`}>{t('team.cards_layout')}</legend>
            {([8, 2] as const).map((n) => (
              <label key={n} className={choiceCls}>
                <input
                  type="radio"
                  name="per-page"
                  className={radioCls}
                  checked={perPage === n}
                  onChange={() => {
                    setPerPage(n)
                  }}
                />
                <span className="self-center text-sm font-semibold">{t(n === 8 ? 'team.cards_small' : 'team.cards_large')}</span>
              </label>
            ))}
          </fieldset>
          <DownloadButton
            label={t('team.cards_pdf')}
            action={async () => {
              const { joinCardsPdf } = await loadRenderer()
              saveAll(await joinCardsPdf(cards, origin, perPage), 'pdf')
            }}
          />
          <DownloadButton
            label={t('team.cards_zip')}
            action={async () => {
              const { joinCardsZip } = await loadRenderer()
              saveAll(await joinCardsZip(cards, origin), 'zip')
            }}
          />
        </div>
      )}
      {/* Ekranda kartlar tek ızgarada akar; baskıda her `sheet` bir A4 sayfasıdır. */}
      <div
        className={`flex flex-wrap gap-x-5 gap-y-7 [--u:min(1mm,calc((100vw-2.5rem)/95))] print:block ${perPage === 8 ? 'print:[--u:1mm]' : 'print:[--u:2mm]'}`}
      >
        {chunk(cards, perPage).map((sheet) => (
          <div
            key={sheet[0]?.id}
            data-testid="card-sheet"
            className={`contents print:grid print:justify-center print:pt-[12mm] print:not-last:break-after-page ${perPage === 8 ? 'print:grid-cols-[auto_auto]' : 'print:grid-cols-[auto]'}`}
          >
            {sheet.map((card) => (
              <div key={card.id} className="flex flex-col gap-2">
                <TeamCard card={card} origin={origin} />
                <CardActions card={card} origin={origin} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Tek grubun kartını gönderme: telefonda paylaşma menüsü, bilgisayarda indirme; ikisinde de hazır mesaj. */
function CardActions({ card, origin }: { card: JoinCard; origin: string }): JSX.Element {
  const { t } = useTranslation('studio')
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)
  const canSend = canShareFile(new File([], 'kart.png', { type: 'image/png' }))
  const message = cardMessage(t, origin, card)

  const copy = async (): Promise<void> => {
    try {
      // Pano yalnız güvenli bağlamda (https/localhost) vardır.
      const clipboard = navigator.clipboard as Clipboard | undefined
      if (clipboard === undefined) throw new Error('no clipboard')
      await clipboard.writeText(message)
      setCopied('yes')
    } catch {
      setCopied('no')
    }
  }

  return (
    <div className="flex flex-wrap items-start gap-2 print:hidden">
      <DownloadButton
        label={t(canSend ? 'team.cards_send' : 'team.cards_image')}
        ariaLabel={t(canSend ? 'team.cards_send_named' : 'team.cards_image_named', { name: card.name })}
        action={async () => {
          const { joinCardImage } = await loadRenderer()
          await shareOrSave(await joinCardImage(card, origin), message)
        }}
      />
      <button
        type="button"
        className={btnSecondary}
        aria-label={t('team.cards_copy_named', { name: card.name })}
        onClick={() => {
          void copy()
        }}
      >
        {t('team.cards_copy')}
      </button>
      <p role="status" className={`self-center text-sm font-semibold ${copied === 'no' ? 'text-bad' : ''}`}>
        {copied === null ? '' : t(copied === 'yes' ? 'team.cards_copied' : 'team.cards_copy_failed')}
      </p>
    </div>
  )
}
