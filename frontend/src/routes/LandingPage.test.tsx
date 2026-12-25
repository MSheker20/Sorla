import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { describe, expect, it, vi } from 'vitest'

import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'
import { CURRENT } from '@/lib/changelog'

import { routes } from './routes'

function renderAt(path: string, lang: 'tr' | 'en') {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, lang)
  const i18n = createI18n()
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <I18nextProvider i18n={i18n}>
      <RouterProvider router={router} />
    </I18nextProvider>,
  )
  return { i18n }
}

describe('açılış sayfası', () => {
  it('Türkçe wordmark ve metni gösterir', async () => {
    renderAt('/', 'tr')
    expect(await screen.findByRole('heading', { level: 1, name: 'Sorla' })).toBeInTheDocument()
    expect(screen.getByText('Sınıfta, salonda, sahnede: canlı bilgi yarışması.')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Arayüz dili' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Oyuna katıl' })).toHaveAttribute('href', '/play')
    expect(screen.getByRole('link', { name: 'Stüdyo' })).toHaveAttribute('href', '/studio')
    expect(screen.getByRole('link', { name: 'Nasıl kullanılır?' })).toHaveAttribute('href', '/help')
    expect(screen.getByRole('link', { name: 'sorla@msheker.dev' })).toHaveAttribute('href', 'mailto:sorla@msheker.dev')
    expect(screen.getByRole('link', { name: 'Kaynak kodu' })).toHaveAttribute('href', 'https://github.com/MSheker20/Sorla')
  })

  it('dil düğmesiyle İngilizceye geçer ve seçimi işaretler', async () => {
    const user = userEvent.setup()
    renderAt('/', 'tr')
    const english = await screen.findByRole('button', { name: 'English' })
    expect(english).toHaveAttribute('aria-pressed', 'false')

    await user.click(english)

    expect(
      await screen.findByText('In the classroom, in the hall, on stage: a live quiz.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.documentElement.lang).toBe('en')
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en')
  })
})

describe('tanıtım videosu', () => {
  it('düğme yatay ekranda dile uygun videoyu açar, Kapat odağı geri verir', async () => {
    const user = userEvent.setup()
    renderAt('/', 'tr')
    const open = await screen.findByRole('button', { name: 'Tanıtımı izle' })

    await user.click(open)

    const dialog = screen.getByRole('dialog', { name: 'Sorla tanıtımı' })
    expect(dialog.querySelector('video')).toHaveAttribute('src', '/tanitim/sorla-tr.mp4')

    await user.click(screen.getByRole('button', { name: 'Kapat' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(open).toHaveFocus()
  })

  it('dikey ekranda Reels kesimini seçer', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(orientation: portrait)' }))
    const user = userEvent.setup()
    renderAt('/', 'en')

    await user.click(await screen.findByRole('button', { name: 'Watch the intro' }))

    expect(screen.getByRole('dialog').querySelector('video')).toHaveAttribute('src', '/tanitim/sorla-en-dikey.mp4')
    vi.unstubAllGlobals()
  })
})

describe('yer tutucu ekranlar (play, studio)', () => {
  it.each([
    ['/play', 'Team screen'],
    ['/studio', 'Studio sign-in'],
  ])('%s başlığı gösterir', async (path, title) => {
    renderAt(path, 'en')
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument()
  })

  it('bilinmeyen yol hata sınırında not_found gösterir', async () => {
    renderAt('/yok', 'en')
    expect(
      await screen.findByRole('heading', {
        name: 'The page or record you are looking for was not found.',
      }),
    ).toBeInTheDocument()
  })
})

describe('sürüm ve beta', () => {
  it('açılış sayfası beta rozetini ve sürüm satırını gösterir', async () => {
    renderAt('/', 'tr')
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getAllByText(/Beta/).length).toBeGreaterThan(0)
    expect(screen.getByText(new RegExp(CURRENT.version.replaceAll('.', '\\.')))).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Yenilikler' })).toHaveAttribute('href', '/changelog')
  })

  it('/changelog güncel sürümün notlarını dile göre listeler', async () => {
    renderAt('/changelog', 'en')
    expect(await screen.findByRole('heading', { level: 1, name: 'Release notes' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: new RegExp(CURRENT.version) })).toBeInTheDocument()
    expect(screen.getByText(CURRENT.items.en[0] as string)).toBeInTheDocument()
  })
})
