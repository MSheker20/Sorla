import type { JSX, MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'

import type { LocalizedText, QuizListItem } from '@/api/types'
import { Icon } from '@/components/Icon'
import { plainText } from '@/lib/richText'
import { safeAssetUrl } from '@/lib/theme'

import { formatRelative } from './formatDate'
import { LibraryCard, OpenDot } from './LibraryCard'
import { openTab, useContextMenu } from './menuContext'
import { PlayActions } from './PlayActions'
import { QuestionScene, ThemeDot } from './QuestionScene'
import { resolveText } from './studioLogic'
import { btnSecondary } from './ui'
import { useThemeLook } from './useThemeLook'

/** Kapak: yüklenen görsel; yoksa ilk soru kendi temasıyla çizilir. */
export function QuizCover({ item }: { item: Pick<QuizListItem, 'cover_url' | 'first_question' | 'theme_id'> }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const first = item.first_question
  const look = useThemeLook(first?.theme_id ?? item.theme_id)
  const cover = safeAssetUrl(item.cover_url)
  if (cover !== null) return <img src={cover} alt="" className="aspect-video w-full rounded-[inherit] object-cover" loading="lazy" />
  const text = (v: LocalizedText): string => plainText(resolveText(v, [i18n.language, 'tr', 'en']))
  return <QuestionScene colors={look.colors} style={look.style} text={first === null ? t('question.empty_title') : text(first.text)} options={first?.options.map(text) ?? []} />
}

export function QuizCard({ item }: { item: QuizListItem }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const title = resolveText(item.title, [i18n.language, 'tr', 'en']) || t('quizzes.untitled')
  const look = useThemeLook(item.theme_id)
  const when = item.last_played_at === null ? null : formatRelative(i18n.language, item.last_played_at)
  const played = when !== null ? t('quizzes.played', { when }) : t('quizzes.never_played')
  const count = t('quizzes.questions', { count: item.question_count })
  const base = `/studio/quizzes/${item.id}`
  // Sorusu olmayan quiz oynanamaz: Oyna yerine ilk iş, soru eklemek.
  const empty = item.question_count === 0 && item.open_game_id === null
  const navigate = useNavigate()
  const openMenu = useContextMenu()
  const go = (to: string) => () => {
    void navigate(to)
  }
  const menu = (e: MouseEvent): void => {
    const card = e.currentTarget.closest('[data-library-card]')
    openMenu(
      e,
      title,
      [
        ...(empty
          ? [{ icon: 'plus' as const, tone: 'main' as const, label: t('question.add'), onSelect: go(base) }]
          : [
              {
                icon: item.open_game_id === null ? ('player-play' as const) : ('player-track-next' as const),
                tone: 'main' as const,
                label: item.open_game_id === null ? t('play.open') : t('play.resume'),
                onSelect: () => {
                  card?.querySelector<HTMLButtonElement>('button[data-play]')?.click()
                },
              },
              { icon: 'bulb' as const, label: t('demo.try'), onSelect: go(`/studio/demo?quiz=${item.id}`) },
            ]),
        { icon: 'edit', label: t('quizzes.edit'), onSelect: go(base) },
        {
          icon: 'external-link',
          label: t('menu.new_tab'),
          onSelect: () => {
            openTab(base)
          },
        },
        { icon: 'history', group: true, label: t('quizzes.history'), onSelect: go(`${base}/games`) },
        { icon: 'settings', label: t('quizzes.settings_delete'), onSelect: go(`${base}/settings`) },
      ],
      { detail: `${count} · ${played}`, tint: look.tint },
    )
  }
  const shared = item.sharing?.status ?? 'private'
  const status =
    item.open_game_id !== null ? (
      <>
        <OpenDot />
        {t('quizzes.open_game')}
      </>
    ) : item.incomplete_count > 0 ? (
      <span className="font-semibold text-warn">{t('quizzes.incomplete', { count: item.incomplete_count })}</span>
    ) : (
      <>
        <ThemeDot colors={look.colors} />
        {item.theme_count > 1 ? t('quizzes.more_themes', { name: look.name, count: item.theme_count - 1 }) : look.name}
      </>
    )
  return (
    <LibraryCard
      title={title}
      to={base}
      tint={look.tint}
      cover={<QuizCover item={item} />}
      play={
        empty ? (
          <Link to={base} className={btnSecondary} aria-label={`${t('question.add')}: ${title}`}>
            <Icon name="plus" className="size-4.5" />
            {t('question.add')}
          </Link>
        ) : (
          <PlayActions quizId={item.id} openGameId={item.open_game_id} name={title} />
        )
      }
      detail={`${count} · ${played}`}
      morph={`quiz-${item.id}`}
      onMenu={menu}
      footer={
        <>
          {status}
          {shared !== 'private' && <span className={shared === 'removed' ? 'font-semibold text-warn' : undefined}>{t(`sharing.card.${shared}`)}</span>}
        </>
      }
    />
  )
}
