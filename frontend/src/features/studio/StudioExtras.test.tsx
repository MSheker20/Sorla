import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import * as client from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { DisplayKeyInfo, HostSessionInfo, SessionSummary, TeamDevice } from '@/api/types'

import {
  COMP_ID,
  ME,
  makeCompetition,
  makeQuestion,
  makeStage,
  makeTeam,
  mockApi,
  renderStudio,
  type Call,
  type Handler,
} from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn(), apiDownload: vi.fn(), saveBlob: vi.fn() }
})

const DETAIL = `/studio/competitions/${COMP_ID}`
const C = `/competitions/${COMP_ID}`

function dump(store: Storage): string {
  return Array.from({ length: store.length }, (_, i) => `${store.key(i) ?? ''}=${store.getItem(store.key(i) ?? '') ?? ''}`).join('\n')
}

let sessions: SessionSummary[]
let keys: DisplayKeyInfo[]
let hosts: HostSessionInfo[]
let devices: TeamDevice[]

function setup(extra: Record<string, Handler> = {}): Call[] {
  return mockApi({
    'GET /me': () => ME,
    [`GET ${C}`]: () => makeCompetition(),
    [`GET ${C}/readiness`]: () => ({ ready: true, problems: [], warnings: [] }),
    [`GET ${C}/results`]: () => ({ stages: [] }),
    [`GET ${C}/stages`]: () => [makeStage('s1', 'Eleme'), makeStage('s2', 'Final')],
    [`GET ${C}/sessions`]: () => sessions,
    [`GET ${C}/display-keys`]: () => keys,
    [`GET ${C}/host-sessions`]: () => hosts,
    [`GET ${C}/teams`]: () => [makeTeam('t1', 'Kartallar', { device_count: 2 })],
    'GET /stages/s1/teams': () => [],
    'GET /teams/t1/devices': () => devices,
    ...extra,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
  sessions = [
    { id: 'ses1', stage_id: 's1', status: 'finished', started_at: '2026-11-30T10:00:00Z', ended_at: '2026-11-30T11:00:00Z', question_count: 7 },
  ]
  keys = [{ id: 'k1', label: 'Salon', created_at: '2026-11-30T10:00:00Z', last_seen_at: null }]
  hosts = [{ id: 'h1', label: 'Sunucu tableti', created_at: '2026-11-30T10:00:00Z', last_seen_at: '2026-11-30T10:30:00Z', expires_at: '2026-12-01T10:00:00Z' }]
  devices = [{ id: 'd1', label: 'Telefon 1', last_seen_at: '2026-11-30T10:30:00Z' }]
})
afterEach(() => {
  clearSession('admin')
})

describe('oturumlar', () => {
  it('oturumu etap adı, durum ve soru sayısıyla listeler; CSV indirmeleri oturum kimliğiyle çağrılır', async () => {
    vi.mocked(client.apiDownload).mockResolvedValue({ blob: new Blob(['x']), filename: null })
    setup()
    const user = userEvent.setup()
    renderStudio(DETAIL)
    const table = await screen.findByRole('table', { name: 'Yarışma oturumları' })
    const row = within(table).getByText('Eleme').closest('tr') as HTMLElement
    expect(within(row).getByText('Bitti')).toBeInTheDocument()
    expect(within(row).getByText('7')).toBeInTheDocument()
    await user.click(within(row).getByRole('button', { name: 'Eleme oturumu: cevaplar (CSV)' }))
    await user.click(within(row).getByRole('button', { name: 'Eleme oturumu: puan olayları (CSV)' }))
    await waitFor(() => {
      expect(client.saveBlob).toHaveBeenCalledTimes(2)
    })
    expect(vi.mocked(client.apiDownload).mock.calls.map((c) => c[0])).toEqual(['/sessions/ses1/answers.csv', '/sessions/ses1/score-events.csv'])
  })

  it('oturum yoksa boş durum gösterir', async () => {
    sessions = []
    setup()
    renderStudio(DETAIL)
    expect(await screen.findByText('Bu yarışmada henüz oturum yok.')).toBeInTheDocument()
  })
})

describe('erişim: ekran anahtarları', () => {
  it('anahtar oluşturur; adres bir kez gösterilir, kopyalanır ve kapatılınca kaybolur', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const calls = setup({
      [`POST ${C}/display-keys`]: () => ({ id: 'k2', key: 'RAWKEY', display_url: 'https://sorla.example/display#k=RAWKEY' }),
    })
    const user = userEvent.setup()
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderStudio(DETAIL)
    await user.type(await screen.findByLabelText('Etiket (isteğe bağlı)'), 'Sahne')
    await user.click(screen.getByRole('button', { name: 'Anahtar oluştur' }))
    const url = await screen.findByLabelText('Ekran adresi')
    expect(url).toHaveValue('https://sorla.example/display#k=RAWKEY')
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ label: 'Sahne' })
    await user.click(screen.getByRole('button', { name: 'Adresi kopyala' }))
    expect(writeText).toHaveBeenCalledWith('https://sorla.example/display#k=RAWKEY')
    expect(await screen.findByText('Adres kopyalandı.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Kopyaladım, kapat' }))
    expect(screen.queryByLabelText('Ekran adresi')).not.toBeInTheDocument()
    // Ham anahtar hiçbir depoya yazılmaz.
    expect(dump(localStorage)).not.toContain('RAWKEY')
    expect(dump(sessionStorage)).not.toContain('RAWKEY')
  })

  it('409 display_key_limit çevrilir', async () => {
    setup({
      [`POST ${C}/display-keys`]: () => {
        throw new ApiError('display_key_limit', 409)
      },
    })
    const user = userEvent.setup()
    renderStudio(DETAIL)
    await user.click(await screen.findByRole('button', { name: 'Anahtar oluştur' }))
    expect(await screen.findByText('Ekran anahtarı sınırına ulaşıldı.')).toBeInTheDocument()
  })

  it('iptal onay ister; onaylanınca DELETE gider', async () => {
    const calls = setup({ [`DELETE ${C}/display-keys/k1`]: () => ({}) })
    const user = userEvent.setup()
    renderStudio(DETAIL)
    await user.click(await screen.findByRole('button', { name: 'İptal et: Salon' }))
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Evet, iptal et' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'DELETE' && c.path === `${C}/display-keys/k1`)).toBe(true)
    })
    expect(await screen.findByText('Anahtar iptal edildi.')).toBeInTheDocument()
  })
})

describe('erişim: host oturumları', () => {
  it('listeler ve onaylı iptal eder', async () => {
    const calls = setup({ [`DELETE ${C}/host-sessions/h1`]: () => ({}) })
    const user = userEvent.setup()
    renderStudio(DETAIL)
    expect(await screen.findByText('Sunucu tableti')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'İptal et: Sunucu tableti' }))
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Evet, iptal et' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'DELETE' && c.path === `${C}/host-sessions/h1`)).toBe(true)
    })
  })
})

describe('grup cihazları', () => {
  it('cihaz listesini açar ve onaylı iptal eder', async () => {
    const calls = setup({ 'DELETE /teams/t1/devices/d1': () => ({}) })
    const user = userEvent.setup()
    renderStudio(`${DETAIL}/teams`)
    await user.click(await screen.findByRole('button', { name: 'Kartallar cihazlarını göster veya gizle' }))
    expect(await screen.findByText('Telefon 1')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cihazı iptal et: Telefon 1' }))
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Evet, iptal et' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'DELETE' && c.path === '/teams/t1/devices/d1')).toBe(true)
    })
    expect(await screen.findByText('Cihaz iptal edildi.')).toBeInTheDocument()
  })
})

describe('kaydedilmemiş değişiklik uyarısı', () => {
  async function dirtyTitle(user: ReturnType<typeof userEvent.setup>): Promise<void> {
    const input = await screen.findByLabelText(/Başlık \(Türkçe\)/)
    await user.type(input, ' 2')
  }

  it('kirli formda rota değişimi engellenir; "Kal" yerinde bırakır, "Ayrıl" geçer', async () => {
    setup()
    const user = userEvent.setup()
    const { router } = renderStudio(DETAIL)
    await dirtyTitle(user)
    await user.click(screen.getByRole('link', { name: 'Etaplar' }))
    expect(await screen.findByRole('alertdialog', { name: 'Kaydedilmemiş değişiklikler var' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(DETAIL)
    await user.click(screen.getByRole('button', { name: 'Burada kal' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(router.state.location.pathname).toBe(DETAIL)
    await user.click(screen.getByRole('link', { name: 'Etaplar' }))
    await user.click(await screen.findByRole('button', { name: 'Ayrıl, değişiklikleri at' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`${DETAIL}/stages`)
    })
  })

  it('temiz formda uyarı yoktur', async () => {
    setup({ [`GET ${C}/stages`]: () => [] , 'GET /scoring-rules': () => ['fixed'] })
    const user = userEvent.setup()
    const { router } = renderStudio(DETAIL)
    await screen.findByLabelText(/Başlık \(Türkçe\)/)
    await user.click(screen.getByRole('link', { name: 'Etaplar' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`${DETAIL}/stages`)
    })
  })

  it('kayıttan sonra uyarı kalkar', async () => {
    setup({ [`PATCH ${C}`]: () => makeCompetition() , 'GET /scoring-rules': () => ['fixed'] })
    const user = userEvent.setup()
    const { router } = renderStudio(DETAIL)
    await dirtyTitle(user)
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByText('Kaydedildi.')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Etaplar' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`${DETAIL}/stages`)
    })
  })

  it('sekme kapatma uyarısı yalnız kirliyken açılır', async () => {
    setup()
    const user = userEvent.setup()
    renderStudio(DETAIL)
    await screen.findByLabelText(/Başlık \(Türkçe\)/)
    const clean = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(clean)
    expect(clean.defaultPrevented).toBe(false)
    await dirtyTitle(user)
    const dirty = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(dirty)
    expect(dirty.defaultPrevented).toBe(true)
  })

  it('soru formunda da kirli uyarısı çıkar', async () => {
    setup({ 'GET /stages/s1/questions': () => [makeQuestion('q1', 'Soru')] })
    const user = userEvent.setup()
    const { router } = renderStudio(`${DETAIL}/questions?stage=s1`)
    await user.click(await screen.findByRole('button', { name: 'Soru ekle' }))
    const text = await screen.findByLabelText(/Soru metni \(Türkçe\)/)
    await user.type(text, 'x')
    await user.click(screen.getByRole('link', { name: '← Yarışma' }))
    expect(router.state.location.pathname).toBe(`${DETAIL}/questions`)
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
  })
})

describe('bildirim (toast)', () => {
  it('kayıt başarısı role=status bölgesinde duyurulur ve süre sonunda kalkar', async () => {
    setup({ [`PATCH ${C}`]: () => makeCompetition() })
    const user = userEvent.setup()
    renderStudio(DETAIL)
    await user.type(await screen.findByLabelText(/Başlık \(Türkçe\)/), '!')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    const msg = await screen.findByText('Kaydedildi.')
    const region = msg.closest('[aria-live="polite"]')
    expect(region).toHaveAttribute('role', 'status')
    expect(screen.getAllByText('Kaydedildi.')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Bildirimi kapat' }))
    expect(screen.queryByText('Kaydedildi.')).not.toBeInTheDocument()
  })
})

describe('soruyu başka etaba kopyalama', () => {
  it('target_stage_id gönderir; hedef seçilmeden düğme kapalıdır', async () => {
    const calls = setup({
      'GET /stages/s1/questions': () => [makeQuestion('q1', 'Soru bir')],
      'POST /questions/q1/duplicate': () => makeQuestion('q9', 'Kopya', { stage_id: 's2' }),
    })
    const user = userEvent.setup()
    renderStudio(`${DETAIL}/questions?stage=s1`)
    const copy = await screen.findByRole('button', { name: '1. soruyu seçili etaba kopyala' })
    expect(copy).toBeDisabled()
    await user.selectOptions(screen.getByRole('combobox', { name: '1. soru için hedef etap' }), 'Final')
    await user.click(copy)
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ target_stage_id: 's2' })
    })
    expect(await screen.findByText('Soru “Final” etabına kopyalandı.')).toBeInTheDocument()
  })
})
