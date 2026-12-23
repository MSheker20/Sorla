import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import type { Theme } from '@/api/types'
import { detectSlots, snapshotOf } from '@/features/display/soundSlots'
import { createI18n, LANGUAGE_STORAGE_KEY, loadStudioNamespace } from '@/i18n'

import { ThemeStage } from './ThemeStage'
import { SCENES, sceneScripts, type Scene, type SceneMessage } from './themeScenes'

const THEME: Theme = { colors: null, font_family: 'system', style: 'stamp', assets: {} }

describe('tanıtım sahneleri', () => {
  const scripts = sceneScripts({ language: 'tr', question: 'Soru?', options: ['1', '2', '3', '4'], teams: ['A', 'B', 'C', 'D', 'E', 'F'] })

  it.each<[Scene, string[]]>([
    ['lobby', ['join', 'join', 'join', 'join', 'join']],
    ['question', ['question', 'start', 'answer', 'answer']],
    ['reveal', ['lock', 'correct']],
    ['final', ['final']],
  ])('%s oynarken gerçek ekranın sesleri sırayla çalar', (scene, slots) => {
    const shots = scripts[scene].steps.map(([, state]) => snapshotOf(state()))
    expect(shots.slice(1).flatMap((next, i) => detectSlots(shots[i] ?? null, next))).toEqual(slots)
  })

  it('doğru şık yalnız cevap sahnesinin sonunda vardır', () => {
    for (const scene of SCENES) {
      const steps = scripts[scene].steps.map(([, state]) => state())
      const revealed = steps.filter((s) => s.question?.correct_option_id !== undefined)
      expect(revealed.map((s) => s.session?.status)).toEqual(scene === 'reveal' ? ['revealed'] : [])
    }
  })
})

describe('ThemeStage', () => {
  beforeAll(() => loadStudioNamespace())

  it('durgun açılır; "Sesli oynat" dört sahneyi sırayla gösterip durur; yabancı mesaj yok sayılır', async () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
    const user = userEvent.setup()
    render(
      <I18nextProvider i18n={createI18n()}>
        <ThemeStage theme={THEME} />
      </I18nextProvider>,
    )
    const win = screen.getByTitle<HTMLIFrameElement>('Canlı önizleme').contentWindow
    if (win === null) throw new Error('çerçeve yok')
    const post = vi.spyOn(win, 'postMessage').mockImplementation(() => undefined)
    const last = (): SceneMessage => post.mock.lastCall?.[0] as SceneMessage
    const send = (data: unknown, source: Window = win): void => {
      act(() => {
        window.dispatchEvent(new MessageEvent('message', { data, source, origin: window.location.origin }))
      })
    }
    send({ ready: true }, window)
    expect(post).not.toHaveBeenCalled()
    send({ ready: true })
    expect(last()).toMatchObject({ kind: 'show', scene: 'question', loud: false })
    const sent = post.mock.calls.length
    send({ ready: true }) // yenilenen çerçeve sahneyi yeniden alır
    expect(post.mock.calls.length).toBe(sent + 1)

    await user.click(screen.getByRole('button', { name: 'Cevap' }))
    expect(last()).toMatchObject({ kind: 'play', scene: 'reveal', loud: false })
    send({ done: 'reveal', run: last().run })
    expect(last()).toMatchObject({ kind: 'show', scene: 'reveal' })

    await user.click(screen.getByRole('button', { name: 'Sesli oynat' }))
    for (const scene of SCENES) {
      expect(last()).toMatchObject({ kind: 'play', scene, loud: true })
      send({ done: scene, run: last().run - 1 }) // eski oynatmanın bitişi
      expect(last()).toMatchObject({ scene })
      send({ done: scene, run: last().run })
    }
    expect(last()).toMatchObject({ kind: 'show', scene: 'final', loud: false })
    expect(screen.getByRole('button', { name: 'Sesli oynat' })).toBeInTheDocument()
  })
})
