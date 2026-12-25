import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { AdminAccount, LiveGame, PlatformEvent, SiteStatus } from '@/api/types'

import { ME, mockApi, renderStudio, type Handler } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn() }
})

const URL_ = 'https://sorla.example/set-password#t=kod'
const account = (over: Partial<AdminAccount>): AdminAccount => ({
  id: 'u2', name: 'Okul', email: 'okul@example.test', status: 'active', created_at: '2026-12-01T10:00:00Z',
  last_login_at: null, quiz_count: 3, media_bytes: 2048, open_game_count: 0, ...over,
})
const EVENTS: PlatformEvent[] = [
  { id: 1, source: 'command', action: 'account_disabled', account_name: 'Okul', account_email: 'okul@example.test', created_at: '2026-12-24T10:00:00Z' },
]

const game = (over: Partial<LiveGame>): LiveGame => ({
  id: 'g1', account_name: 'Okul', started_at: '2026-12-25T10:00:00Z', playing: true, status: 'answering', stage: 2, stage_count: 3, question: 7, question_count: 20,
  tiebreak: false, team_count: 5, last_activity_at: '2026-12-25T10:30:00Z', host_connected: true, ...over,
})
const STATUS: SiteStatus = {
  version: 'abcdef1234567', built_at: '2026-12-25T09:00:00Z', disk: { free_bytes: 12 * 1024 ** 3, total_bytes: 40 * 1024 ** 3 },
  last_backup: { finished_at: '2026-12-25T00:16:00Z', verified: true, offsite: false }, last_backup_success_at: '2026-12-24T00:16:00Z', backup_stale: false,
}

function setup(accounts: AdminAccount[], more: Record<string, Handler> = {}): ReturnType<typeof mockApi> {
  return mockApi({
    'GET /me': () => ({ ...ME, is_platform_owner: true }),
    'GET /admin/accounts': () => accounts,
    'GET /admin/events': () => EVENTS,
    'GET /admin/games': () => [],
    'GET /admin/status': () => STATUS,
    ...more,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'token')
})
afterEach(() => {
  clearSession('admin')
})

describe('Yönetim sayfası', () => {
  it('hesapları ve son işlemleri gösterir; kendi hesabında "Dondur", dondurulmuşta bağlantı düğmesi yoktur', async () => {
    setup([account({ id: ME.id, name: 'Ben' }), account({}), account({ id: 'u3', name: 'Kulüp', status: 'disabled' }), account({ id: 'u4', name: 'Yeni', status: 'password_pending' })])
    renderStudio('/studio/admin')
    expect(await screen.findByRole('button', { name: 'Okul: hesabı dondur' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ben: hesabı dondur' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Kulüp: hesabı yeniden aç' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Kulüp: şifre bağlantısı oluştur' })).not.toBeInTheDocument()
    expect(screen.getByText('Şifre bekleniyor')).toBeInTheDocument()
    const events = await screen.findByRole('list', { name: 'Son işlemler' })
    expect(within(events).getByText('Hesap donduruldu')).toBeInTheDocument()
    expect(within(events).getByText('Sunucu komutu')).toBeInTheDocument()
  })

  it('hesap açar ve bağlantıyı bir kez gösterir', async () => {
    const calls = setup([account({})], { 'POST /admin/accounts': () => ({ account_id: 'u9', url: URL_, expires_at: '2026-12-27T10:00:00Z' }) })
    const user = userEvent.setup()
    renderStudio('/studio/admin')
    await user.click(await screen.findByRole('button', { name: 'Hesap aç' }))
    const dialog = screen.getByRole('dialog', { name: 'Hesap aç' })
    expect(within(dialog).getByLabelText('Ad')).toHaveFocus()
    await user.type(within(dialog).getByLabelText('Ad'), ' Yeni Okul ')
    await user.type(within(dialog).getByLabelText('E-posta'), 'yeni@example.test')
    await user.type(within(dialog).getByLabelText('Onaylamak için kendi şifreniz'), 'benim-sifrem')
    await user.click(within(dialog).getByRole('button', { name: 'Hesap aç' }))
    expect(await screen.findByLabelText('Bağlantı')).toHaveValue(URL_)
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Yeni Okul', email: 'yeni@example.test', current_password: 'benim-sifrem' })
    await user.click(screen.getByRole('button', { name: 'Bağlantıyı kopyala' }))
    expect(await screen.findByText('Kopyalandı.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Kapat' }))
    expect(screen.queryByDisplayValue(URL_)).not.toBeInTheDocument()
  })

  it('dondurma açık oyunu onaydan önce söyler; hız sınırını saniyesiyle anlatır, sonra dondurur', async () => {
    let limited = true
    const calls = setup([account({ open_game_count: 2 })], {
      'POST /admin/accounts/u2/disable': () => {
        if (limited) throw new ApiError('rate_limited', 429, 42)
        return {}
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/admin')
    await user.click(await screen.findByRole('button', { name: 'Okul: hesabı dondur' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/2 açık oyunu var/)).toBeInTheDocument()
    const confirm = within(dialog).getByRole('button', { name: 'Dondur' })
    expect(confirm).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Onaylamak için kendi şifreniz'), 'benim-sifrem')
    await user.click(confirm)
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('42 saniye sonra yeniden deneyin')
    limited = false
    await user.click(confirm)
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(screen.getByText('Okul donduruldu.')).toBeInTheDocument()
    expect(calls.filter((c) => c.path === '/admin/accounts').length).toBeGreaterThan(2)
  })

  it('site sahibi olmayan hesap menüde Yönetim görmez, adresi açarsa bulunamadı iletisi alır', async () => {
    mockApi({ 'GET /me': () => ({ ...ME, is_platform_owner: false }) })
    renderStudio('/studio/admin')
    expect(await screen.findByRole('alert')).toHaveTextContent(/bulunamadı/i)
    expect(screen.queryByRole('button', { name: 'Tekrar dene' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Hesap' }))
    expect(screen.getByRole('link', { name: 'Hesap ayarları' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Yönetim' })).not.toBeInTheDocument()
  })

  it('site sahibinin hesap menüsünde Yönetim bağlantısı vardır', async () => {
    setup([account({})])
    renderStudio('/studio/admin')
    await screen.findByRole('button', { name: 'Hesap aç' })
    await userEvent.click(screen.getByRole('button', { name: 'Hesap' }))
    expect(screen.getByRole('link', { name: 'Yönetim' })).toHaveAttribute('href', '/studio/admin')
  })

  it('canlı oyunları oynanan ve sessiz diye ayırır; eşitlik turunda soru sayısı yerine tur yazar', async () => {
    setup([account({})], {
      'GET /admin/games': () => [
        game({}),
        game({ id: 'g2', account_name: 'Kulüp', tiebreak: true, question: 21 }),
        game({ id: 'g3', account_name: 'Dernek', playing: false, status: '', stage: 0, question: 0, host_connected: false }),
      ],
    })
    renderStudio('/studio/admin')
    const playing = within(await screen.findByRole('list', { name: 'Şu an oynanıyor' })).getAllByRole('listitem')
    expect(playing).toHaveLength(2)
    expect(playing[0]).toHaveTextContent('OkulSüre akıyor · Etap 2/3 · Soru 7/20Sunucu bağlı5 grup')
    expect(playing[1]).toHaveTextContent('Süre akıyor · Etap 2/3 · Eşitlik turu')
    expect(playing[1]).not.toHaveTextContent('21')
    const quiet = screen.getByRole('list', { name: /Açık ama sessiz/ })
    expect(quiet).toHaveTextContent('DernekEtap başlamadıSunucu bağlı değil')
  })

  it('Durum sürümü, diski ve yedeğin sonucunu gösterir; uyarı yalnız yedek eskiyince ya da hiç yokken çıkar', async () => {
    let status = STATUS
    setup([account({})], { 'GET /admin/status': () => status })
    const { qc } = renderStudio('/studio/admin')
    const region = await screen.findByRole('region', { name: 'Durum' })
    expect(await within(region).findByText(/\(abcdef1\)/)).toBeInTheDocument()
    expect(within(region).getByText('12.0 GiB / 40.0 GiB')).toBeInTheDocument()
    expect(within(region).getByText('Doğrulandı').nextSibling).toHaveTextContent('Evet')
    expect(within(region).getByText('Dışarı kopyalandı').nextSibling).toHaveTextContent('Hayır')
    expect(within(region).queryByRole('alert')).not.toBeInTheDocument()

    status = { ...STATUS, backup_stale: true }
    await qc.invalidateQueries({ queryKey: ['studio', 'admin'] })
    expect(await within(region).findByRole('alert')).toHaveTextContent('26 saatten eski')
    status = { ...STATUS, disk: null, last_backup: null, last_backup_success_at: null, backup_stale: true }
    await qc.invalidateQueries({ queryKey: ['studio', 'admin'] })
    await waitFor(() => {
      expect(within(region).getByRole('alert')).toHaveTextContent('Başarılı bir gece yedeği kaydı yok.')
    })
    expect(within(region).queryByText('Doğrulandı')).not.toBeInTheDocument()
  })
})
