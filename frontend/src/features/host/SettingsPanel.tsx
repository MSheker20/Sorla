import { useEffect, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'

import { canSetLocale, canSetPlayersEnabled, isInteractiveTarget, isPlainKey, localeOptions, nextLocale } from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { inputCls, panelCls, headingCls } from './ui'

function languageName(code: string, ui: string): string {
  try {
    return new Intl.DisplayNames([ui], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}

/** Oturum ayarları: yarışmacı ekranı anahtarı (`set_players_enabled`) ve içerik dili (`set_locale`). */
export function SettingsPanel({
  state,
  runner,
  connected,
}: {
  state: HostState
  runner: HostRunner
  connected: boolean
}): JSX.Element | null {
  const { t, i18n } = useTranslation('host')
  const session = state.session
  // Seçenekler yarışmanın içerik dilleridir; metinde eksik çeviri olsa da (sunucu varsayılana düşer).
  const locales = localeOptions(state)
  const showLocale = session !== null && canSetLocale(session.status) && locales.length > 1
  const idle = !connected || runner.pending !== null
  const sessionId = session?.id
  const version = session?.version
  const current = session?.content_locale
  const runAction = runner.runAction
  const localeKey = locales.join(',')
  // D: içerik dilini sıradakine geçirir (DESIGN §5.2). Cevap penceresinde `set_locale` kapalıdır, A–F şık harfleriyle çakışmaz.
  useEffect(() => {
    if (!showLocale || idle || sessionId === undefined || version === undefined || current === undefined) return undefined
    const next = nextLocale(localeKey.split(','), current)
    const onKey = (e: KeyboardEvent): void => {
      if (e.code !== 'KeyD' || !isPlainKey(e) || isInteractiveTarget(e.target) || next === null) return
      e.preventDefault()
      void runAction(sessionId, 'set_locale', version, { locale: next })
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  }, [showLocale, idle, sessionId, version, current, localeKey, runAction])
  if (session === null) return null
  const showPlayers = canSetPlayersEnabled(session.status)
  if (!showPlayers && !showLocale) return null
  const disabled = !connected || runner.pending !== null

  return (
    <section aria-label={t('settings.label')} className={`${panelCls} flex flex-col gap-3`}>
      <h2 className={headingCls}>{t('settings.label')}</h2>
      {showPlayers && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            role="switch"
            aria-checked={session.players_enabled}
            aria-describedby="players-enabled-hint"
            disabled={disabled}
            className="inline-flex min-h-[2.75rem] items-center gap-3 rounded-1 border-(length:--bw-1) border-ink px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => {
              void runner.runAction(session.id, 'set_players_enabled', session.version, { enabled: !session.players_enabled })
            }}
          >
            <span aria-hidden="true" className="font-mono">
              {session.players_enabled ? '[■]' : '[ ]'}
            </span>
            {t('settings.players_enabled')}
          </button>
          <span id="players-enabled-hint" className="text-sm text-ink-muted">
            {t('settings.players_hint')}
          </span>
        </div>
      )}
      {showLocale && (
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="content-locale" className="text-sm font-semibold">
            {t('settings.locale')}
          </label>
          <select
            id="content-locale"
            className={`${inputCls} w-auto`}
            value={session.content_locale}
            disabled={disabled}
            onChange={(e) => {
              void runner.runAction(session.id, 'set_locale', session.version, { locale: e.target.value })
            }}
          >
            {locales.map((l) => (
              <option key={l} value={l}>
                {languageName(l, i18n.language)}
              </option>
            ))}
          </select>
        </div>
      )}
    </section>
  )
}
