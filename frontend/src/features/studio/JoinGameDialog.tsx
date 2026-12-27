import { useQuery } from '@tanstack/react-query'
import { useState, useSyncExternalStore, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { getPlayState } from '@/api/client'
import { getToken, subscribeSession } from '@/api/session'
import type { PlayState } from '@/api/types'
import { Dialog } from '@/components/Dialog'
import { Icon } from '@/components/Icon'
import { TeamMark } from '@/components/team/TeamMark'
import { JoinForm } from '@/features/play/JoinForm'
import { isLastStage } from '@/features/play/own'
import { currentLanguage } from '@/i18n'

import { studioKeys } from './studioApi'
import { btnIcon, helpCls } from './ui'

/** Oyun bitti ya da iptal edildi: geri dönülecek bir şey yok. */
function isOver(state: PlayState): boolean {
  const status = state.session?.status
  return status === 'aborted' || (status === 'finished' && isLastStage(state))
}

/**
 * Stüdyodan oyuna katılma (DESIGN §5.4): PIN ya da grup kodu, sonra oyun aynı sekmede açılır.
 * Cihaz zaten bir oyundaysa önce o gruba dönmeyi önerir.
 */
export default function JoinGameDialog({ onClose }: { onClose: () => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const navigate = useNavigate()
  // Katılım token'ı pencere kapanmadan yazılır; form açıldıktan sonra geri dönüş görünümüne geçilmez.
  const [fresh, setFresh] = useState(() => getToken('play') === null)
  const signedIn = useSyncExternalStore(subscribeSession, () => getToken('play') !== null)
  const current = useQuery({
    queryKey: studioKeys.playSession(),
    queryFn: ({ signal }) => getPlayState(currentLanguage(i18n), signal),
    enabled: !fresh && signedIn,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
  const showForm = fresh || !signedIn || (current.data !== undefined && isOver(current.data))

  const go = (): void => {
    onClose()
    void navigate('/play')
  }

  const shell = (title: string, body: JSX.Element): JSX.Element => (
    <Dialog
      title={title}
      onClose={onClose}
      className="max-w-lg p-6"
      hero={
        <div className="flex items-center gap-3">
          <h2 className="min-w-0 flex-1 text-xl font-extrabold wrap-anywhere">{title}</h2>
          <button type="button" className={btnIcon} aria-label={t('join.close')} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
      }
    >
      {body}
    </Dialog>
  )

  if (showForm) return <JoinForm onJoined={go}>{(body, waitingName) => shell(waitingName ?? t('join.title'), <>{body}</>)}</JoinForm>

  const state = current.data
  return shell(
    t('join.current_title'),
    current.isPending ? (
      <p role="status" className="text-ink-muted">
        {t('status.loading')}
      </p>
    ) : (
      <>
        {state !== undefined && (
          <div className="flex items-center gap-3 rounded-2 border-(length:--bw-2) border-edge bg-paper-2 p-4">
            <TeamMark team={state.team} size="2.5rem" />
            <div className="min-w-0">
              <p className="text-lg font-bold wrap-anywhere">{state.team.name.text}</p>
              {state.game !== undefined && <p className={`${helpCls} wrap-anywhere`}>{state.game.title.text}</p>}
            </div>
          </div>
        )}
        <button type="button" className="min-h-[3.5rem] rounded-pill bg-accent px-4 text-lg font-bold text-on-accent transition-[filter,scale] duration-(--dur-fast) ease-(--ease-out) hover:brightness-110 active:scale-97" onClick={go}>
          {t('join.resume')}
        </button>
        <div>
          <button
            type="button"
            className="min-h-11 text-left font-bold underline underline-offset-4"
            onClick={() => {
              setFresh(true)
            }}
          >
            {t('join.other')}
          </button>
          <p className={helpCls}>{t('join.other_hint')}</p>
        </div>
      </>
    ),
  )
}
