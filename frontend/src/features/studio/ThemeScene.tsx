import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { DisplayState, Theme } from '@/api/types'
import { audioEngine } from '@/features/display/audioEngine'
import { DisplayView } from '@/features/display/DisplayView'
import { useScreenChrome } from '@/hooks/useScreenChrome'
import { currentLanguage } from '@/i18n'

import { studioText } from './errorText'
import { sceneScripts, type SceneMessage, type SceneReply } from './themeScenes'

function reply(message: SceneReply): void {
  window.parent.postMessage(message, window.location.origin)
}

/** Sesler yalnız sesli oynatmada çalar: sessizde temanın ses dosyaları sahneye verilmez. */
function muted(theme: Theme): Theme {
  return { ...theme, assets: Object.fromEntries(Object.entries(theme.assets).filter(([kind]) => !kind.startsWith('sound_'))) }
}

/**
 * Rota: /theme-scene — tema tanıtımının ekranı. Gerçek DisplayView'i örnek veriyle çizer; ayrı belge olması gerekir,
 * çünkü tema `<html>`'e yazılır ve ölçüler ekran genişliğine bağlıdır. Yalnız kendi kökenindeki üst pencereyi dinler.
 */
export default function ThemeScene(): JSX.Element | null {
  useScreenChrome('display', 'paper')
  const { i18n } = useTranslation('studio')
  const [msg, setMsg] = useState<SceneMessage | null>(null)
  const [frame, setFrame] = useState<{ state: DisplayState; at: number; run: number } | null>(null)

  useEffect(() => {
    const onMessage = (e: MessageEvent<Partial<SceneMessage> | null>): void => {
      if (e.source !== window.parent || e.origin !== window.location.origin) return
      if (e.data?.kind === 'show' || e.data?.kind === 'play') setMsg(e.data as SceneMessage)
    }
    window.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('message', onMessage)
    }
  }, [])

  // Üst sayfa geç dinleyebilir (sayfa geçişi sürerken effect'leri bekler): ilk mesaj gelene dek yinelenir.
  const waiting = msg === null
  useEffect(() => {
    if (!waiting) return
    reply({ ready: true })
    const id = window.setInterval(reply, 200, { ready: true })
    return () => {
      window.clearInterval(id)
    }
  }, [waiting])

  useEffect(() => {
    if (msg === null) return
    const script = sceneScripts({
      language: currentLanguage(i18n),
      question: studioText(i18n, 'theme.preview_question'),
      options: ['a', 'b', 'c', 'd'].map((id) => studioText(i18n, `theme.sample_option.${id}`)),
      teams: ['1', '2', '3', '4', '5', '6'].map((id) => studioText(i18n, `theme.sample_team.${id}`)),
    })[msg.scene]
    const draw = (state: () => DisplayState): void => {
      setFrame({ state: state(), at: Date.now(), run: msg.run })
    }
    if (msg.loud) void audioEngine.start()
    else audioEngine.reset()
    // Durgun sahne: giriş hareketleri son hâline getirilir; geç inen stil paketi için birkaç kez.
    const settle = (): void => {
      for (const a of document.getAnimations()) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish()
    }
    const timers =
      msg.kind === 'show'
        ? [window.setTimeout(draw, 0, script.still), ...[40, 200, 600].map((ms) => window.setTimeout(settle, ms))]
        : [
            ...script.steps.map(([at, state]) => window.setTimeout(draw, at, state)),
            window.setTimeout(() => {
              reply({ done: msg.scene, run: msg.run })
            }, script.length),
          ]
    return () => {
      timers.forEach((id) => {
        window.clearTimeout(id)
      })
    }
  }, [msg, i18n])

  if (msg === null || frame === null) return null
  return <DisplayView key={frame.run} state={{ ...frame.state, theme: msg.loud ? msg.theme : muted(msg.theme) }} connected receivedAt={frame.at} />
}
