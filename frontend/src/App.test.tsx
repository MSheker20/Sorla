import { screen, render } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

/** `App` modül düzeyinde tarayıcı yönlendiricisi kurar; adres her testte yeniden içe aktarılarak seçilir. */
async function renderAppAt(path: string) {
  vi.resetModules()
  window.history.pushState({}, '', path)
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  const { App } = await import('./App')
  return render(
    <I18nextProvider i18n={createI18n()}>
      <App />
    </I18nextProvider>,
  )
}

beforeEach(() => {
  window.history.pushState({}, '', '/')
})

describe('App rotaları', () => {
  it('"/" açılış sayfasını çizer', async () => {
    await renderAppAt('/')
    expect(await screen.findByRole('heading', { level: 1, name: 'Soru perdede, cevap cebinizde.' })).toBeInTheDocument()
  })

  it('"/play" anahtarsız katılım ekranını çizer', async () => {
    await renderAppAt('/play')
    expect(await screen.findByLabelText(/PIN/)).toBeInTheDocument()
  })

  it('"/display" anahtarsız oturum bulunamadı ekranını çizer', async () => {
    await renderAppAt('/display')
    expect(await screen.findByRole('heading', { name: 'Bu ekran için oturum bulunamadı' })).toBeInTheDocument()
  })

  it('bilinmeyen adres hata sınırına düşer (çökme yok)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await renderAppAt('/yok-boyle-bir-sayfa')
    expect(await screen.findByRole('heading')).toBeInTheDocument()
    spy.mockRestore()
  })
})
