import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import * as client from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import { RouteError } from '@/components/RouteError'
import { mockApi, renderStudio, ME } from '@/features/studio/studioTestUtils'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'
import { CURRENT } from '@/lib/changelog'
import { deviceName } from '@/lib/device'

import { feedbackPageKey } from './feedbackPage'

vi.mock('@/api/client', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/api/client')>()), apiRequest: vi.fn() }))

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  setSession('admin', 'token')
  window.history.replaceState(null, '', '/studio/help?x=1#gizli')
})
afterEach(() => {
  clearSession('admin')
  clearSession('host')
  window.history.replaceState(null, '', '/')
})

describe('geri bildirim penceresi', () => {
  it('sayfayı kapatmadan açılır, boş mesajı göndermez, gönderince teşekkür eder', async () => {
    let fail = true
    const calls = mockApi({
      'GET /me': () => ME,
      'POST /feedback': () => {
        if (fail) throw new ApiError('rate_limited', 429)
        return {}
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/help')
    const opener = await screen.findByRole('button', { name: 'Geri bildirim yazın' })
    await user.click(opener)
    const dialog = await screen.findByRole('dialog', { name: 'Geri bildirim' })
    expect(dialog).not.toHaveAttribute('aria-modal')
    expect(screen.getByRole('heading', { name: 'Yardım' })).toBeInTheDocument()
    expect(screen.getByLabelText('Ne oldu?')).toHaveFocus()
    expect(dialog).toHaveTextContent(`hesabınız, Yardım, sürüm ${CURRENT.version}`)

    await user.click(screen.getByRole('button', { name: 'Gönder' }))
    expect(screen.getByText('Mesajınızı yazın.')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'POST')).toBe(false)

    await user.click(screen.getByRole('radio', { name: 'Öneri' }))
    await user.type(screen.getByLabelText('Ne olsa işiniz kolaylaşırdı?'), 'Daha büyük yazı')
    // Yazılmış mesaj Esc ile gitmez; menüden yeniden açmak da silmez.
    await user.keyboard('{Escape}')
    await user.click(opener)
    expect(screen.getByLabelText('Ne olsa işiniz kolaylaşırdı?')).toHaveValue('Daha büyük yazı')

    await user.click(screen.getByRole('button', { name: 'Gönder' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Çok fazla deneme')
    fail = false
    await user.click(screen.getByRole('button', { name: 'Gönder' }))
    expect(await screen.findByRole('dialog', { name: 'Mesajınız ulaştı' })).toBeInTheDocument()
    expect(calls.filter((c) => c.method === 'POST').at(-1)?.body).toEqual({ kind: 'idea', message: 'Daha büyük yazı', page: '/studio/help', version: CURRENT.version, error: '' })
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('sayfa değişince açık kalır ve çift gönderimi tek istek yapar', async () => {
    let finish: (v: unknown) => void = () => undefined
    const calls = mockApi({ 'GET /me': () => ME, 'GET /themes': () => [], 'POST /feedback': () => new Promise((r) => (finish = r)) })
    const user = userEvent.setup()
    const { router } = renderStudio('/studio/help')
    await user.click(await screen.findByRole('button', { name: 'Geri bildirim' }))
    await user.type(await screen.findByLabelText('Ne oldu?'), 'Bozuk')
    await router.navigate('/studio/themes')
    await screen.findByRole('heading', { name: 'Temalar' })
    const field = screen.getByLabelText('Ne oldu?')
    expect(field).toHaveValue('Bozuk')
    const form = field.closest('form')
    if (form === null) throw new Error('form yok')
    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1)
    finish({})
    expect(await screen.findByText(/Bildirimler'den haber vereceğiz/)).toBeInTheDocument()
  })
})

describe('hata sayfası', () => {
  function Broken(): never {
    throw new Error('yüklenemedi https://site.test/a.js?k=GIZLI#p=1234')
  }
  const show = (path: string): void => {
    window.history.replaceState(null, '', path)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const router = createMemoryRouter([{ path: '*', Component: Broken, ErrorBoundary: RouteError }], { initialEntries: [path] })
    render(
      <I18nextProvider i18n={createI18n()}>
        <RouterProvider router={router} />
      </I18nextProvider>,
    )
  }

  it('hatayı ayrıntısıyla bildirir, adresteki gizli parçayı göndermez', async () => {
    const calls = mockApi({ 'POST /feedback': () => ({}) })
    const user = userEvent.setup()
    show('/studio/quizzes')
    await user.click(await screen.findByRole('button', { name: 'Bu hatayı bildir' }))
    await user.type(await screen.findByLabelText('Ne oldu?'), 'Açılmadı')
    expect(screen.getByRole('dialog')).toHaveTextContent('Error: yüklenemedi https://site.test/a.js')
    await user.click(screen.getByRole('button', { name: 'Gönder' }))
    await waitFor(() => {
      expect(calls[0]?.body).toMatchObject({ page: '/studio/quizzes', error: 'Error: yüklenemedi https://site.test/a.js' })
    })
  })

  it('host oturumu host ucuna yazar', async () => {
    const calls = mockApi({ 'POST /host/feedback': () => ({}) })
    setSession('host', 'shk_x', 'g1')
    const user = userEvent.setup()
    show('/host/g1')
    await user.click(await screen.findByRole('button', { name: 'Bu hatayı bildir' }))
    await user.type(await screen.findByLabelText('Ne oldu?'), 'x')
    await user.click(screen.getByRole('button', { name: 'Gönder' }))
    expect(await screen.findByText(/oyunu açan hesaba/)).toBeInTheDocument()
    expect(calls[0]?.path).toBe('/host/feedback')
    expect(vi.mocked(client.apiRequest).mock.calls[0]?.[1]).toMatchObject({ auth: 'host' })
  })

  it('yarışmacıya ve yansıtma ekranına düğme göstermez', () => {
    for (const path of ['/play', '/display', '/']) {
      show(path)
    }
    expect(screen.getAllByRole('link', { name: 'Ana sayfaya dön' })).toHaveLength(3)
    expect(screen.queryByRole('button', { name: 'Bu hatayı bildir' })).not.toBeInTheDocument()
  })
})

it('yolu sayfa adına, tarayıcıyı kısa ada çevirir', () => {
  expect(feedbackPageKey('/studio/')).toBe('home')
  expect(feedbackPageKey('/studio/quizzes/new')).toBe('quiz_create')
  expect(feedbackPageKey('/studio/quizzes/1')).toBe('quiz_editor')
  expect(feedbackPageKey('/studio/quizzes/1/settings')).toBe('quiz_settings')
  expect(feedbackPageKey('/studio/competitions/1/games')).toBe('games')
  expect(feedbackPageKey('/studio/competitions/1')).toBe('competitions')
  expect(feedbackPageKey('/host/1')).toBe('host')
  expect(feedbackPageKey('/bilinmeyen')).toBeNull()
  expect(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0 Safari/537.36')).toBe('Chrome (Mac)')
  expect(deviceName('Mozilla/5.0 (Linux; Android 14) Chrome/140.0 Mobile Safari/537.36 EdgA/140')).toBe('Edge (Android)')
  expect(deviceName('curl/8')).toBe('')
})
