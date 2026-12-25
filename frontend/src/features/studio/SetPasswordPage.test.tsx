import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { clearSession, getToken, setSession } from '@/api/session'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'
import '@/i18n/studio'

import SetPasswordPage from './SetPasswordPage'

const GOOD = 'yeni-uzun-sifre-1'
const fetchMock = vi.fn<typeof fetch>()

function reply(status: number, error?: string, headers: Record<string, string> = {}): void {
  const body = error === undefined ? { success: true, data: {} } : { success: false, error }
  fetchMock.mockImplementationOnce(() => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })))
}

function open(hash: string): ReturnType<typeof createMemoryRouter> {
  window.history.replaceState(null, '', `/set-password${hash}`)
  const router = createMemoryRouter(
    [
      { path: '/set-password', element: <SetPasswordPage /> },
      { path: '/studio', element: <p>stüdyo</p> },
    ],
    { initialEntries: ['/set-password'] },
  )
  render(
    <I18nextProvider i18n={createI18n()}>
      <RouterProvider router={router} />
    </I18nextProvider>,
  )
  return router
}

async function submit(first: string, second = first): Promise<void> {
  const user = userEvent.setup()
  await user.clear(screen.getByLabelText('Yeni şifre'))
  await user.type(screen.getByLabelText('Yeni şifre'), first)
  await user.clear(screen.getByLabelText('Yeni şifre (tekrar)'))
  await user.type(screen.getByLabelText('Yeni şifre (tekrar)'), second)
  await user.click(screen.getByRole('button', { name: 'Şifreyi kaydet' }))
}

beforeEach(() => {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  // Aynı sekmede açık olan başka bir stüdyo oturumu.
  setSession('admin', 'baska-oturum')
})
afterEach(() => {
  clearSession('admin')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('şifre belirleme sayfası', () => {
  it('kodu adresten hemen siler ve kimliksiz gönderir; başka hesap açıksa sayfada uyarır, oturum kalır', async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined))
    const router = open('#t=gizli-kod')
    expect(window.location.hash).toBe('')
    reply(200)
    reply(200)
    await submit(GOOD)
    expect(await screen.findByRole('status')).toHaveTextContent('Şifreniz kaydedildi. Bu sekmede başka bir hesap açık; giriş için önce çıkış yapın.')
    expect(router.state.location.pathname).toBe('/set-password')
    expect(screen.queryByLabelText('Yeni şifre')).not.toBeInTheDocument()
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toMatch(/\/auth\/password-link$/)
    expect(JSON.parse(init?.body as string)).toEqual({ token: 'gizli-kod', password: GOOD })
    expect(new Headers(init?.headers).has('Authorization')).toBe(false)
    expect(getToken('admin')).toBe('baska-oturum')
    expect(JSON.stringify(logs.flatMap((l) => l.mock.calls))).not.toContain('gizli-kod')
  })

  it('açık oturum yoksa giriş sayfasına gider', async () => {
    clearSession('admin')
    const router = open('#t=kod')
    reply(200)
    await submit(GOOD)
    expect(await screen.findByText('stüdyo')).toBeInTheDocument()
    expect(router.state.historyAction).toBe('REPLACE')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('açık oturum şifresi değişen hesabınsa artık geçersizdir: silinir ve giriş sayfası açılır', async () => {
    open('#t=kod')
    reply(200)
    reply(401, 'unauthorized')
    await submit(GOOD)
    expect(await screen.findByText('stüdyo')).toBeInTheDocument()
    expect(getToken('admin')).toBeNull()
  })

  it('geçersiz bağlantının 401 yanıtı açık stüdyo oturumunu düşürmez', async () => {
    open('#t=eski-kod')
    reply(401, 'invalid_ticket')
    await submit(GOOD)
    expect(await screen.findByRole('alert')).toHaveTextContent('Bağlantı geçersiz ya da süresi dolmuş.')
    expect(screen.queryByLabelText('Yeni şifre')).not.toBeInTheDocument()
    expect(getToken('admin')).toBe('baska-oturum')
  })

  it('zayıf ve eşleşmeyen şifre sunucuya gitmez; hız sınırında form kalır', async () => {
    open('#t=kod')
    await submit('kisa')
    expect(screen.getByLabelText('Yeni şifre')).toHaveAttribute('aria-invalid', 'true')
    await submit(GOOD, 'baska-uzun-sifre')
    expect(screen.getByRole('alert')).toHaveTextContent('Şifreler eşleşmiyor.')
    expect(fetchMock).not.toHaveBeenCalled()
    reply(429, 'rate_limited', { 'Retry-After': '30' })
    await submit(GOOD)
    expect(await screen.findByRole('alert')).toHaveTextContent(/Çok/)
    expect(screen.getByRole('button', { name: 'Şifreyi kaydet' })).toBeEnabled()
  })

  it('kodsuz açılınca form yerine açıklama çıkar; aynı sekmeye yapıştırılan yeni bağlantı formu açar', () => {
    open('')
    expect(screen.getByRole('alert')).toHaveTextContent('yalnız size gönderilen bağlantıyla açılır')
    act(() => {
      window.history.replaceState(null, '', '/set-password#t=yeni-kod')
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    expect(screen.getByLabelText('Yeni şifre')).toBeInTheDocument()
    expect(window.location.hash).toBe('')
  })
})
