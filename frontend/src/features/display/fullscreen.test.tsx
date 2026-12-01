import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createI18n } from '@/i18n'

import { state } from './fixtures'
import { DisplayView } from './DisplayView'

let fullscreenElement: Element | null = null
const request = vi.fn(() => Promise.resolve())
const exit = vi.fn(() => Promise.resolve())

function enableApi(): void {
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true })
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreenElement })
  Object.defineProperty(document.documentElement, 'requestFullscreen', { configurable: true, value: request })
  Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit })
}

function disableApi(): void {
  // jsdom'da Fullscreen API yoktur: tanımları kaldır.
  Reflect.deleteProperty(document, 'fullscreenEnabled')
  Reflect.deleteProperty(document, 'fullscreenElement')
  Reflect.deleteProperty(document.documentElement, 'requestFullscreen')
  Reflect.deleteProperty(document, 'exitFullscreen')
}

function renderLobby() {
  return render(
    <I18nextProvider i18n={createI18n()}>
      <DisplayView state={state({ status: 'lobby' })} connected receivedAt={Date.now()} />
    </I18nextProvider>,
  )
}

/** Tarayıcının tam ekrana geçtiğini/çıktığını taklit eder. */
function setFullscreen(on: boolean): void {
  fullscreenElement = on ? document.documentElement : null
  act(() => {
    document.dispatchEvent(new Event('fullscreenchange'))
  })
}

describe('tam ekran düğmesi', () => {
  beforeEach(() => {
    fullscreenElement = null
    request.mockClear()
    exit.mockClear()
  })
  afterEach(disableApi)

  it('Fullscreen API yoksa çizilmez', () => {
    disableApi()
    renderLobby()
    expect(screen.queryByRole('button', { name: 'Tam ekran' })).not.toBeInTheDocument()
  })

  it('API varsa üst şeritte aria-pressed=false ile çizilir ve en az 44 px hedeftir', () => {
    enableApi()
    renderLobby()
    const button = screen.getByRole('button', { name: 'Tam ekran' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(button.closest('header')).not.toBeNull()
    expect(button.className).toContain('44px')
  })

  it('tıklayınca tam ekran ister; fullscreenchange ile durum güncellenir; tekrar tıklayınca çıkar', async () => {
    enableApi()
    const user = userEvent.setup()
    renderLobby()
    const button = screen.getByRole('button', { name: 'Tam ekran' })

    await user.click(button)
    expect(request).toHaveBeenCalledTimes(1)
    // Durum yalnız tarayıcı olayından gelir; istek tek başına düğmeyi basılı yapmaz.
    expect(button).toHaveAttribute('aria-pressed', 'false')

    setFullscreen(true)
    expect(button).toHaveAttribute('aria-pressed', 'true')

    await user.click(button)
    expect(exit).toHaveBeenCalledTimes(1)
    setFullscreen(false)
    expect(button).toHaveAttribute('aria-pressed', 'false')
  })

  it('Esc ile (tarayıcı) çıkılınca düğme basılı durumdan döner', () => {
    enableApi()
    renderLobby()
    setFullscreen(true)
    expect(screen.getByRole('button', { name: 'Tam ekran' })).toHaveAttribute('aria-pressed', 'true')
    setFullscreen(false)
    expect(screen.getByRole('button', { name: 'Tam ekran' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('klavyeyle (Enter) tetiklenir', async () => {
    enableApi()
    const user = userEvent.setup()
    renderLobby()
    screen.getByRole('button', { name: 'Tam ekran' }).focus()
    await user.keyboard('{Enter}')
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('F tuşu geçiş yapar; Ctrl+F ve yazı alanındaki f yapmaz', async () => {
    enableApi()
    const user = userEvent.setup()
    renderLobby()
    await user.keyboard('f')
    expect(request).toHaveBeenCalledTimes(1)

    await user.keyboard('{Control>}f{/Control}')
    expect(request).toHaveBeenCalledTimes(1)

    const input = document.createElement('input')
    document.body.append(input)
    input.focus()
    await user.keyboard('f')
    expect(request).toHaveBeenCalledTimes(1)
    input.remove()
  })

  it('IME bileşimi sırasındaki f (isComposing) geçiş yapmaz', () => {
    enableApi()
    renderLobby()
    fireEvent.keyDown(document.body, { key: 'f', isComposing: true })
    expect(request).not.toHaveBeenCalled()
  })

  it('başka bir işleyici olayı engellediyse (defaultPrevented) f geçiş yapmaz', () => {
    enableApi()
    renderLobby()
    const block = (event: Event): void => {
      event.preventDefault()
    }
    document.addEventListener('keydown', block)
    fireEvent.keyDown(document.body, { key: 'f' })
    document.removeEventListener('keydown', block)
    expect(request).not.toHaveBeenCalled()
    fireEvent.keyDown(document.body, { key: 'f' })
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('tarayıcı isteği reddederse hata fırlatmaz', async () => {
    enableApi()
    request.mockImplementationOnce(() => Promise.reject(new Error('izin yok')))
    const user = userEvent.setup()
    renderLobby()
    await user.click(screen.getByRole('button', { name: 'Tam ekran' }))
    expect(screen.getByRole('button', { name: 'Tam ekran' })).toHaveAttribute('aria-pressed', 'false')
  })
})
