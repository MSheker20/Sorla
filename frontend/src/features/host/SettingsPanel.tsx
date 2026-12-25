import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'

import { ConfirmDialog } from './ConfirmDialog'
import { canSetLocale, canSetPlayersEnabled, isTerminalStatus, localeOptions } from './hostLogic'
import type { HostRunner } from './useHostRunner'
import { inputCls, sectionHeadCls } from './ui'

function languageName(code: string, ui: string): string {
  try {
    return new Intl.DisplayNames([ui], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}

/** Oturum ayarları: yarışmacı ekranı (`set_players_enabled`), şıkların süreyle gelmesi (`set_options_with_timer`), büyük final (`set_grand_final`) ve içerik dili (`set_locale`). */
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
  const [confirming, setConfirming] = useState(false)
  const session = state.session
  // Seçenekler yarışmanın içerik dilleridir; metinde eksik çeviri olsa da (sunucu varsayılana düşer).
  const locales = localeOptions(state)
  const showLocale = session !== null && canSetLocale(session.status) && locales.length > 1
  if (session === null) return null
  const showPlayers = canSetPlayersEnabled(session.status)
  const showOptions = !isTerminalStatus(session.status)
  if (!showPlayers && !showLocale && !showOptions) return null
  const disabled = !connected || runner.pending !== null
  const setGrandFinal = (enabled: boolean): void => {
    setConfirming(false)
    void runner.runAction(session.id, 'set_grand_final', session.version, { enabled })
  }

  return (
    <section aria-label={t('settings.label')} className="flex flex-col gap-3">
      <h3 className={sectionHeadCls}>{t('settings.label')}</h3>
      {showPlayers && (
        <SettingSwitch
          id="players-enabled"
          on={session.players_enabled}
          disabled={disabled}
          label={t('settings.players_enabled')}
          hint={t('settings.players_hint')}
          onToggle={(enabled) => {
            void runner.runAction(session.id, 'set_players_enabled', session.version, { enabled })
          }}
        />
      )}
      {showOptions && (
        <SettingSwitch
          id="options-with-timer"
          on={session.options_with_timer}
          disabled={disabled}
          label={t('settings.options_with_timer')}
          hint={t('settings.options_with_timer_hint')}
          onToggle={(enabled) => {
            void runner.runAction(session.id, 'set_options_with_timer', session.version, { enabled })
          }}
        />
      )}
      {showOptions && session.grand_final !== undefined && (
        <SettingSwitch
          id="grand-final"
          on={session.grand_final}
          disabled={disabled || session.grand_final_locked === true}
          label={t('settings.grand_final')}
          hint={t(session.grand_final_locked === true ? 'settings.grand_final_locked' : 'settings.grand_final_hint')}
          onToggle={(enabled) => {
            if (session.scores_closed === true) setConfirming(true)
            else setGrandFinal(enabled)
          }}
        />
      )}
      {confirming && session.scores_closed === true && (
        <ConfirmDialog
          title={t('confirm.scores_title')}
          body={t('confirm.scores_body')}
          yes={t('confirm.scores_yes')}
          onClose={() => {
            setConfirming(false)
          }}
          onYes={() => {
            if (!disabled) setGrandFinal(false)
          }}
        />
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

function SettingSwitch({ id, on, disabled, label, hint, onToggle }: { id: string; on: boolean; disabled: boolean; label: string; hint: string; onToggle: (on: boolean) => void }): JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-describedby={`${id}-hint`}
        disabled={disabled}
        className="inline-flex min-h-[2.75rem] items-center gap-3 rounded-1 border-(length:--bw-1) border-edge px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
        onClick={() => {
          onToggle(!on)
        }}
      >
        <span aria-hidden="true" className="font-mono">
          {on ? '[■]' : '[ ]'}
        </span>
        {label}
      </button>
      <span id={`${id}-hint`} className="text-sm text-ink-muted">
        {hint}
      </span>
    </div>
  )
}
