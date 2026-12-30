import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { AccountOverride, AccountRequest, AdminAccount, FeedbackMessage, LiveGame, PlatformEvent, SiteStatus } from '@/api/types'

import { ME, mockApi, renderStudio, type Handler } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn() }
})

const URL_ = 'https://sorla.example/set-password#t=kod'
const account = (over: Partial<AdminAccount>): AdminAccount => ({
  id: 'u2', name: 'Okul', email: 'okul@example.test', status: 'active', created_at: '2026-12-01T10:00:00Z',
  last_login_at: null, quiz_count: 3, media_bytes: 2048, open_game_count: 0,
  duty: 'member', plan: 'standard', overrides: [], capabilities: { explore: true, share: true, media_quota_mb: 500, open_games: null, teams_per_game: 100 }, ...over,
})
const override = (over: Partial<AccountOverride>): AccountOverride => ({
  capability: 'media_quota_mb', value: 2048, expires_at: null, reason: null, created_at: '2026-12-20T10:00:00Z', ...over,
})
const EVENTS: PlatformEvent[] = [
  { id: 1, source: 'command', action: 'account_disabled', account_name: 'Okul', account_email: 'okul@example.test', created_at: '2026-12-24T10:00:00Z' },
]

const game = (over: Partial<LiveGame>): LiveGame => ({
  id: 'g1', account_name: 'Okul', started_at: '2026-12-25T10:00:00Z', playing: true, status: 'answering', stage: 2, stage_count: 3, question: 7, question_count: 20,
  tiebreak: false, team_count: 5, last_activity_at: '2026-12-25T10:30:00Z', host_connected: true, ...over,
})
const STATUS: SiteStatus = {
  version: 'abcdef1234567', built_at: '2026-12-25T09:00:00Z', disk: { free_bytes: 12 * 1024 ** 3, total_bytes: 40 * 1024 ** 3 }, uploads_blocked: false,
  last_backup: { finished_at: '2026-12-25T00:16:00Z', verified: true, offsite: false }, last_backup_success_at: '2026-12-24T00:16:00Z', backup_stale: false,
}

function setup(accounts: AdminAccount[], more: Record<string, Handler> = {}): ReturnType<typeof mockApi> {
  return mockApi({
    'GET /me': () => ({ ...ME, is_platform_owner: true }),
    'GET /admin/accounts': () => accounts,
    'GET /admin/events': () => EVENTS,
    'GET /admin/games': () => [],
    'GET /admin/status': () => STATUS,
    'GET /admin/settings': () => ({ media_quota_mb: 500 }),
    'GET /admin/account-requests': () => [],
    'GET /admin/feedback': () => [],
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
  it('hesapları ve son işlemleri gösterir; satır ayrıntıya bağlanır', async () => {
    setup(
      [account({ duty: 'moderator', plan: 'trusted', overrides: [override({})] }), account({ id: 'u4', name: 'Yeni', status: 'password_pending' })],
      { 'GET /admin/events': () => [...EVENTS, { ...EVENTS[0], id: 2, action: 'override_set', source: 'panel' }] },
    )
    renderStudio('/studio/admin')
    expect(await screen.findByRole('link', { name: 'Okul: düzenle' })).toHaveAttribute('href', '/studio/admin/accounts/u2')
    const [first] = within(screen.getByRole('list', { name: 'Hesaplar' })).getAllByRole('listitem')
    expect(first).toHaveTextContent('EtkinModeratörGüvenilir1 istisna')
    expect(first).toHaveTextContent('/ 500 MB')
    expect(screen.getByText('Şifre bekleniyor')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Site' }))
    const events = await screen.findByRole('list', { name: 'Son işlemler' })
    expect(within(events).getByText('Hesap donduruldu')).toBeInTheDocument()
    expect(within(events).getByText('Sunucu komutu')).toBeInTheDocument()
    expect(within(events).getByText('İstisna kaydedildi')).toBeInTheDocument()
  })

  it('son işlemler eski → yeni değeri, sebebi ve yapanı gösterir; bilinmeyen işlem sayfayı bozmaz', async () => {
    const base = { ...EVENTS[0], source: 'panel', actor_name: 'Yönetici' }
    const until = { value: 0, expires_at: '2027-01-02T10:00:00Z', reason: 'Reklam' }
    setup([account({})], {
      'GET /admin/events': () => [
        { ...base, id: 9, action: 'plan_changed', detail: { from: 'limited', to: 'trusted' } },
        { ...base, id: 8, action: 'override_removed', detail: { capability: 'media_quota_mb', from: { value: 2048, expires_at: null }, to: null } },
        { ...base, id: 7, action: 'share_suspended', detail: { capability: 'share', from: null, to: until, quiz_id: 'q' } },
        { ...base, id: 6, action: 'quiz_removed', detail: { quiz_id: 'q', quiz_title: { tr: 'Şarkılar' }, reason: 'spam' } },
        { ...base, id: 5, action: 'yeni_islem', detail: { bir: 1 } },
        { ...base, id: 4, action: 'account_created', actor_name: null, detail: null },
        { ...base, id: 3, action: 'default_quota_changed', detail: { from: 500, to: 1024 } },
      ],
    })
    renderStudio('/studio/admin?bolum=site')
    const rows = within(await screen.findByRole('list', { name: 'Son işlemler' })).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Kısıtlı → Güvenilir')
    expect(rows[0]).toHaveTextContent('Yapan: Yönetici · Panel')
    expect(rows[1]).toHaveTextContent('Depolama: 2 GB → site varsayılanı')
    expect(rows[2]).toHaveTextContent(/Paylaşma: paketteki değer → Kapalı \(2 Oca 2027.* tarihine kadar\) · Sebep: Reklam/)
    expect(rows[3]).toHaveTextContent('Şarkılar · Sebep: Reklam/spam')
    expect(rows[4]).toHaveTextContent('yeni_islem')
    expect(rows[5]).not.toHaveTextContent('Yapan')
    expect(rows[6]).toHaveTextContent('Depolama varsayılanı değiştirildi')
    expect(rows[6]).toHaveTextContent('500 MB → 1 GB')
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
    renderStudio('/studio/admin/accounts/u2')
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
    renderStudio('/studio/admin?bolum=site')
    const playing = within(await screen.findByRole('list', { name: 'Şu an oynanıyor' })).getAllByRole('listitem')
    expect(playing).toHaveLength(2)
    expect(playing[0]).toHaveTextContent('OkulSüre akıyor · Etap 2/3 · Soru 7/20Host bağlı5 grup')
    expect(playing[1]).toHaveTextContent('Süre akıyor · Etap 2/3 · Eşitlik turu')
    expect(playing[1]).not.toHaveTextContent('21')
    const quiet = screen.getByRole('list', { name: /Açık ama sessiz/ })
    expect(quiet).toHaveTextContent('DernekEtap başlamadıHost bağlı değil')
  })

  it('Durum sürümü, diski ve yedeğin sonucunu gösterir; uyarı disk dolmak üzereyken ve yedek eskiyince ya da hiç yokken çıkar', async () => {
    let status = STATUS
    setup([account({})], { 'GET /admin/status': () => status })
    const { qc } = renderStudio('/studio/admin?bolum=site')
    const region = await screen.findByRole('region', { name: 'Durum' })
    expect(await within(region).findByText(/\(abcdef1\)/)).toBeInTheDocument()
    expect(within(region).getByText('12.0 GB / 40.0 GB')).toBeInTheDocument()
    expect(within(region).getByText('Doğrulandı').nextSibling).toHaveTextContent('Evet')
    expect(within(region).getByText('Dışarı kopyalandı').nextSibling).toHaveTextContent('Hayır')
    expect(within(region).queryByRole('alert')).not.toBeInTheDocument()

    status = { ...STATUS, uploads_blocked: true }
    await qc.invalidateQueries({ queryKey: ['studio', 'admin'] })
    expect(await within(region).findByRole('alert')).toHaveTextContent('Disk dolmak üzere; yeni yüklemeler durdu, oyunlar çalışıyor.')
    status = { ...STATUS, backup_stale: true }
    await qc.invalidateQueries({ queryKey: ['studio', 'admin'] })
    expect(await within(region).findByText(/26 saatten eski/)).toHaveRole('alert')
    status = { ...STATUS, disk: null, last_backup: null, last_backup_success_at: null, backup_stale: true }
    await qc.invalidateQueries({ queryKey: ['studio', 'admin'] })
    await waitFor(() => {
      expect(within(region).getByRole('alert')).toHaveTextContent('Başarılı bir gece yedeği kaydı yok.')
    })
    expect(within(region).queryByText('Doğrulandı')).not.toBeInTheDocument()
  })
})

describe('Yönetim: site varsayılanı', () => {
  it('depolama varsayılanını değiştirir; geçersiz değer ve hata girileni silmez', async () => {
    let mb = 500
    let fail = true
    const calls = setup([account({})], {
      'GET /admin/settings': () => ({ media_quota_mb: mb }),
      'PUT /admin/settings': ({ body }) => {
        if (fail) throw new ApiError('internal', 500)
        mb = (body as { media_quota_mb: number }).media_quota_mb
        return {}
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/admin?bolum=site')
    const input = await screen.findByLabelText(/site varsayılanı/)
    const save = screen.getByRole('button', { name: 'Varsayılanı kaydet' })
    expect(input).toHaveValue('500')
    expect(input).toHaveAccessibleDescription(/Düşürmek dosya silmez/)
    expect(save).toBeDisabled()
    await user.clear(input)
    await user.click(save)
    expect(input).toHaveFocus()
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)
    await user.type(input, '300')
    await user.click(save)
    expect(await screen.findByText(/./, { selector: '[aria-live="assertive"] p' })).toBeInTheDocument()
    expect(input).toHaveValue('300')
    fail = false
    await user.click(save)
    expect(await screen.findByText('Site varsayılanı 300 MB oldu.')).toBeInTheDocument()
    expect(calls.filter((c) => c.method === 'PUT').at(-1)?.body).toEqual({ media_quota_mb: 300 })
    expect(input).toHaveValue('300')
    expect(save).toBeDisabled()
  })
})

describe('Yönetim: hesap ayrıntısı', () => {
  const at = '/studio/admin/accounts/u2'

  it('kendi hesabında "Dondur" ve görev seçimi, dondurulmuşta bağlantı düğmesi yoktur', async () => {
    setup([account({ id: ME.id, name: 'Ben' }), account({ status: 'disabled' })])
    const { router } = renderStudio(`/studio/admin/accounts/${ME.id}`)
    expect(await screen.findByText('Site sahibi')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ben: şifre bağlantısı oluştur' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ben: hesabı dondur' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Görev')).not.toBeInTheDocument()
    await router.navigate(at)
    expect(await screen.findByRole('button', { name: 'Okul: hesabı yeniden aç' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Okul: şifre bağlantısı oluştur' })).not.toBeInTheDocument()
  })

  it('yalnız değişen alanları gönderir; hata girilenleri silmez', async () => {
    let fail = true
    let row = account({})
    const calls = setup([], {
      'GET /admin/accounts': () => [row],
      'PATCH /admin/accounts/u2': ({ body }) => {
        if (fail) throw new ApiError('internal', 500)
        row = { ...row, ...(body as Partial<AdminAccount>) }
        return {}
      },
    })
    const user = userEvent.setup()
    renderStudio(at)
    const name = await screen.findByLabelText('Ad')
    const save = screen.getByRole('button', { name: 'Değişiklikleri kaydet' })
    expect(save).toBeDisabled()
    await user.clear(name)
    expect(save).toBeDisabled()
    await user.type(name, 'Yeni ad ')
    await user.click(screen.getByRole('radio', { name: /Kısıtlı/ }))
    await user.click(save)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(name).toHaveValue('Yeni ad ')
    expect(screen.getByRole('radio', { name: /Kısıtlı/ })).toBeChecked()
    fail = false
    await user.click(save)
    expect(await screen.findByText('Hesap güncellendi.')).toBeInTheDocument()
    expect(calls.filter((c) => c.method === 'PATCH').at(-1)?.body).toEqual({ name: 'Yeni ad', plan: 'limited' })
    expect(name).toHaveValue('Yeni ad')
    expect(save).toBeDisabled()
  })

  it('etkin değeri ve kaynağını gösterir; süreli istisna süresizin önündedir ve ayrı kaldırılır', async () => {
    let overrides = [override({ reason: 'Proje' }), override({ value: 100, expires_at: '2027-01-10T10:00:00Z' })]
    const calls = setup([], {
      'GET /admin/accounts': () => [account({ overrides, media_bytes: 300 * 1024 ** 2, capabilities: { ...account({}).capabilities, media_quota_mb: overrides.length === 2 ? 100 : 2048 } })],
      'DELETE /admin/accounts/u2/overrides/media_quota_mb': () => {
        overrides = overrides.slice(0, 1)
        return {}
      },
    })
    const user = userEvent.setup()
    renderStudio(at)
    const row = (await screen.findByRole('heading', { name: 'Kullanım' })).closest('li') as HTMLElement
    expect(row).toHaveTextContent('300 MB / 100 MB (süreli istisna)')
    expect(row).toHaveTextContent('2 GB · Süresiz · Sebep: Proje')
    expect(row).toHaveTextContent('Hesap 300 MB kullanıyor')
    await user.click(within(row).getByRole('button', { name: 'Depolama: süreli istisnayı kaldır' }))
    await waitFor(() => {
      expect(row).toHaveTextContent('300 MB / 2 GB (süresiz istisna)')
    })
    expect(calls.find((c) => c.method === 'DELETE')?.query).toEqual({ kind: 'temporary' })
    await waitFor(() => {
      expect(within(row).getByRole('button', { name: 'Depolama: istisnayı değiştir' })).toHaveFocus()
    })
  })

  it('depolamayı serbest sayı olarak yazar; geçersiz değer ve hata girileni silmez', async () => {
    let fail = true
    const calls = setup([account({})], {
      'PUT /admin/accounts/u2/overrides/media_quota_mb': () => {
        if (fail) throw new ApiError('internal', 500)
        return {}
      },
    })
    const user = userEvent.setup()
    renderStudio(at)
    await user.click(await screen.findByRole('button', { name: 'Depolama: istisna ekle' }))
    const dialog = screen.getByRole('dialog', { name: 'Depolama istisnası' })
    const value = within(dialog).getByLabelText('Değer')
    const save = within(dialog).getByRole('button', { name: 'İstisnayı kaydet' })
    expect(value).toHaveFocus()
    expect(value).toHaveValue('500')
    expect(await within(dialog).findByText('Site varsayılanı: 500 MB')).toBeInTheDocument()
    await user.clear(value)
    await user.click(save)
    expect(value).toHaveFocus()
    expect(value).toHaveAttribute('aria-invalid', 'true')
    await user.type(value, '1,5')
    await user.selectOptions(within(dialog).getByLabelText('Birim'), 'GB')
    await user.selectOptions(within(dialog).getByLabelText('Süre'), '30 gün')
    await user.type(within(dialog).getByLabelText('Sebep (isteğe bağlı)'), 'Proje')
    await user.click(save)
    expect(await within(dialog).findByText(/./, { selector: '[aria-live="assertive"] p' })).toBeInTheDocument()
    expect(value).toHaveValue('1,5')
    fail = false
    await user.click(save)
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(calls.filter((c) => c.method === 'PUT').at(-1)?.body).toEqual({ value: 1536, expires_in_days: 30, reason: 'Proje' })
  })

  it('depolama paketten ayrıdır: kartlarda yazmaz, kaynağı site varsayılanıdır', async () => {
    setup([account({ media_bytes: 300 * 1024 ** 2 })])
    renderStudio(at)
    const plans = await screen.findByRole('radiogroup', { name: 'Paket' })
    expect(plans).not.toHaveTextContent(/MB|GB/)
    await userEvent.click(within(plans).getByRole('radio', { name: /Kısıtlı/ }))
    expect(screen.queryByText(/yeni yükleme durur/)).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Depolama' })).toHaveTextContent('300 MB / 500 MB (site varsayılanı)')
    expect(screen.getByRole('region', { name: 'Sınırlar ve istisnalar' })).not.toHaveTextContent('Depolama')
  })

  it('sınırsız açık oyun null gider; kapatma 0 gider', async () => {
    const calls = setup([account({})], { 'PUT /admin/accounts/u2/overrides/(open_games|share)': () => ({}) })
    const user = userEvent.setup()
    renderStudio(at)
    await user.click(await screen.findByRole('button', { name: 'Açık oyun: istisna ekle' }))
    await user.click(screen.getByRole('button', { name: 'İstisnayı kaydet' }))
    await user.click(await screen.findByRole('button', { name: 'Paylaşma: istisna ekle' }))
    await user.selectOptions(screen.getByLabelText('Değer'), 'Kapalı')
    await user.click(screen.getByRole('button', { name: 'İstisnayı kaydet' }))
    await waitFor(() => {
      expect(calls.filter((c) => c.method === 'PUT').map((c) => c.body)).toEqual([{ value: null }, { value: 0 }])
    })
  })

  it('olmayan hesapta bulunamadı iletisi verir', async () => {
    setup([account({})])
    renderStudio('/studio/admin/accounts/yok')
    expect(await screen.findByRole('alert')).toHaveTextContent('Bu hesap bulunamadı.')
  })
})

const request = (over: Partial<AccountRequest>): AccountRequest => ({
  id: 'r1', name: 'Deniz', email: 'deniz@example.test', place: 'club', note: 'Satranç kulübü', locale: 'tr', created_at: '2026-12-20T10:00:00Z', email_taken: false, ...over,
})

describe('Yönetim: hesap istekleri', () => {
  it('sekme bekleyen sayısını ve istekleri gösterir; hesabı olan adrese hesap açtırmaz', async () => {
    setup([account({})], {
      'GET /admin/account-requests': () => [request({}), request({ id: 'r2', name: 'Okul', email: 'okul@example.test', place: 'school', note: '', email_taken: true })],
    })
    const user = userEvent.setup()
    renderStudio('/studio/admin')
    await user.click(await screen.findByRole('tab', { name: 'İstekler (2)' }))
    const [first, second] = within(screen.getByRole('list', { name: 'Hesap istekleri' })).getAllByRole('listitem')
    expect(first).toHaveTextContent('Denizdeniz@example.testKulüp')
    expect(first).toHaveTextContent('Satranç kulübü')
    expect(first).not.toHaveTextContent('zaten bir hesap')
    expect(second).toHaveTextContent('Bu e-postayla zaten bir hesap var')
    expect(screen.getByRole('button', { name: 'Deniz: hesabı aç' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Okul: hesabı aç' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Okul: isteği reddet' })).toBeInTheDocument()
  })

  it('şifreyle hesabı açar; satır listeden düşse de bağlantı görünür', async () => {
    let rows = [request({})]
    const calls = setup([account({})], {
      'GET /admin/account-requests': () => rows,
      'POST /admin/account-requests/r1/approve': () => {
        rows = []
        return { account_id: 'u9', url: URL_, expires_at: '2026-12-29T10:00:00Z' }
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/admin?bolum=istekler')
    await user.click(await screen.findByRole('button', { name: 'Deniz: hesabı aç' }))
    const dialog = screen.getByRole('dialog', { name: 'Deniz: hesabı aç' })
    const password = within(dialog).getByLabelText('Onaylamak için kendi şifreniz')
    expect(password).toHaveFocus()
    await user.type(password, 'benim-sifrem')
    await user.click(within(dialog).getByRole('button', { name: 'Hesabı aç' }))
    expect(await screen.findByLabelText('Bağlantı')).toHaveValue(URL_)
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ current_password: 'benim-sifrem' })
    expect(await screen.findByText('Bekleyen istek yok.')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'İstekler' })).toBeInTheDocument()
    expect(screen.getByLabelText('Bağlantı')).toHaveValue(URL_)
    await user.click(screen.getByRole('button', { name: 'Kapat' }))
    expect(screen.getByRole('heading', { name: 'Hesap istekleri' })).toHaveFocus()
  })

  it('reddetmeden önce onay ister, sonra listeyi tazeler', async () => {
    let rows = [request({})]
    const calls = setup([account({})], {
      'GET /admin/account-requests': () => rows,
      'POST /admin/account-requests/r1/reject': () => {
        rows = []
        return {}
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/admin?bolum=istekler')
    await user.click(await screen.findByRole('button', { name: 'Deniz: isteği reddet' }))
    expect(screen.getByRole('button', { name: 'Vazgeç' })).toHaveFocus()
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'İsteği reddet' }))
    expect(await screen.findByText('Bekleyen istek yok.')).toBeInTheDocument()
    expect(screen.getByText('Deniz adlı kişinin isteği reddedildi.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Hesap istekleri' })).toHaveFocus()
    expect(calls.filter((c) => c.path === '/admin/accounts').length).toBeGreaterThan(1)
  })
})

const feedback = (over: Partial<FeedbackMessage>): FeedbackMessage => ({
  id: 'f1', kind: 'bug', message: 'Kaydet çalışmıyor', page: '/studio/quizzes/q1/settings', version: '2026.12.21', device: 'Chrome, Mac', error: '', account_name: 'Okul',
  created_at: '2026-12-30T10:00:00Z', resolved_at: null, ...over,
})

describe('Yönetim: geri bildirim', () => {
  it('bekleyenleri gösterir, çözüleni katlı bölüme taşır ve onayla siler', async () => {
    let rows = [feedback({}), feedback({ id: 'f2', kind: 'idea', message: 'Eski fikir', account_name: 'Kulüp', resolved_at: '2026-12-29T10:00:00Z' })]
    const calls = setup([account({})], {
      'GET /admin/feedback': () => rows,
      'POST /admin/feedback/f1/resolve': () => {
        rows = rows.map((r) => ({ ...r, resolved_at: r.resolved_at ?? '2026-12-30T11:00:00Z' }))
        return {}
      },
      'DELETE /admin/feedback/f2': () => {
        rows = rows.filter((r) => r.id !== 'f2')
        return {}
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/admin')
    await user.click(await screen.findByRole('tab', { name: 'Geri bildirim (1)' }))
    const row = within(screen.getByRole('list', { name: 'Bekleyenler' })).getByRole('listitem')
    expect(row).toHaveTextContent('HataOkul')
    expect(row).toHaveTextContent('Kaydet çalışmıyorQuiz ayarları · sürüm 2026.12.21 · Chrome, Mac')
    await user.click(screen.getByRole('button', { name: 'Okul: çözüldü olarak işaretle' }))
    expect(await screen.findByText('Bekleyen geri bildirim yok.')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Geri bildirim' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Bekleyenler' })).toHaveFocus()

    await user.click(screen.getByText('Çözülenler (2)'))
    await user.click(screen.getByRole('button', { name: 'Kulüp: geri bildirimi sil' }))
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Mesajı sil' }))
    expect(await screen.findByText('Çözülenler (1)')).toBeInTheDocument()
    expect(screen.queryByText('Eski fikir')).not.toBeInTheDocument()
  })
})
