import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { Theme } from '@/api/types'

import { studioText } from './errorText'
import { SCENES, type Scene, type SceneMessage, type SceneReply } from './themeScenes'
import { btnSecondary } from './ui'

const W = 1920
const H = 1080

/**
 * Büyük tema önizlemesi: gerçek display görünümü 1920×1080 çerçevede (ThemeScene). Durgun açılır; sahne düğmesi o
 * sahneyi sessiz oynatır, "Sesli oynat" dördünü sesiyle art arda gösterir. Pencere kapanınca çerçeveyle birlikte susar.
 * `compact` (düzenleyici): telefonda bütün düğmeler tek satırdadır.
 */
export function ThemeStage({ theme, compact = false }: { theme: Theme; compact?: boolean }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const run = useRef(0)
  const [scale, setScale] = useState(0)
  /** Çerçevenin hazır oluşu; yenilenen çerçeve yeniden bildirir ve sahneyi yeniden alır. */
  const [ready, setReady] = useState(0)
  const [scene, setScene] = useState<Scene>('question')
  /** Oynatma; `n` aynı sahneyi yeniden başlatır. */
  const [play, setPlay] = useState<{ loud: boolean; n: number } | null>(null)
  const loud = play?.loud === true

  useEffect(() => {
    const el = box.current
    if (el === null || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => {
      if (e !== undefined) setScale(e.contentRect.width / W)
    })
    ro.observe(el)
    return () => {
      ro.disconnect()
    }
  }, [])

  useEffect(() => {
    const onMessage = (e: MessageEvent<SceneReply>): void => {
      if (e.source !== frame.current?.contentWindow || e.origin !== window.location.origin) return
      const d = e.data
      if ('ready' in d) {
        setReady((n) => n + 1)
        return
      }
      if (d.run !== run.current) return
      const next = SCENES[SCENES.indexOf(d.done) + 1]
      if (loud && next !== undefined) setScene(next)
      else setPlay(null)
    }
    window.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('message', onMessage)
    }
  }, [loud])

  // Metin anahtar: aynı içerikli yeni tema nesnesi sahneyi yeniden başlatmaz.
  const themeKey = JSON.stringify(theme)
  useEffect(() => {
    if (ready === 0) return
    run.current += 1
    const message: SceneMessage = { kind: play === null ? 'show' : 'play', loud, scene, theme: JSON.parse(themeKey) as Theme, run: run.current }
    frame.current?.contentWindow?.postMessage(message, window.location.origin)
  }, [ready, themeKey, scene, play, loud])

  const start = (next: Scene, withSound: boolean): void => {
    setScene(next)
    setPlay((p) => ({ loud: withSound, n: (p?.n ?? 0) + 1 }))
  }
  const loudLabel = loud ? t('theme.stage.stop') : t('theme.stage.play_loud')

  return (
    <div className="flex flex-col gap-3">
      <div ref={box} className="relative aspect-video w-full overflow-hidden rounded-1 border-(length:--bw-2) border-edge bg-paper-2">
        <iframe
          ref={frame}
          src="/theme-scene"
          title={t('theme.preview')}
          tabIndex={-1}
          aria-hidden="true"
          inert
          className="pointer-events-none absolute top-0 left-0 border-0"
          style={{ width: W, height: H, transform: `scale(${String(scale)})`, transformOrigin: '0 0' }}
        />
      </div>
      <div className={`flex items-center gap-2 ${compact ? 'max-sm:gap-1' : 'flex-wrap'}`}>
        <div role="group" aria-label={t('theme.stage.group')} className={`flex gap-1 ${compact ? 'min-w-0 max-sm:flex-1' : 'w-full sm:w-auto'}`}>
          {SCENES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={scene === s}
              className={`${btnSecondary} min-w-0 flex-1 px-1 max-sm:text-sm aria-pressed:bg-ink aria-pressed:text-paper sm:px-3`}
              onClick={() => {
                start(s, false)
              }}
            >
              {studioText(i18n, `theme.stage.${s}`)}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={`${btnSecondary} ${compact ? 'max-sm:px-3' : 'max-sm:w-full sm:ml-auto'}`}
          onClick={() => {
            if (loud) setPlay(null)
            else start('lobby', true)
          }}
        >
          <span aria-hidden="true">{loud ? '■' : '♪'}</span>
          <span className={compact ? 'max-sm:sr-only' : undefined}>{loudLabel}</span>
        </button>
      </div>
    </div>
  )
}
