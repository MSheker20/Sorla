import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as client from '@/api/client'
import { ApiError } from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import { joinCardsPdf } from '@/features/cards/renderJoinCard'
import { renderCard } from '@/features/share/renderCard'

import { ME, QUIZ_ID, makeQuestion, makeQuiz, makeTeam, mockApi, renderStudio, type Call } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn(), apiUpload: vi.fn(), apiDownload: vi.fn(), saveBlob: vi.fn() }
})

vi.mock('@/features/share/renderCard', () => ({ renderCard: vi.fn(() => Promise.resolve(new File([], 'k.png'))) }))
vi.mock('@/features/cards/renderJoinCard', () => ({
  joinCardImage: vi.fn(() => Promise.resolve(new File([], 'kart.png'))),
  joinCardsPdf: vi.fn(() => Promise.resolve(new Blob())),
  joinCardsZip: vi.fn(() => Promise.resolve(new Blob())),
}))

const Q = `/quizzes/${QUIZ_ID}`

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
})
afterEach(() => {
  clearSession('admin')
})

describe('quiz oluşturma', () => {
  it('başlık varsayılan dilde zorunlu; geçerli formda POST /quizzes ve editöre gider', async () => {
    const calls = mockApi({
      'GET /me': () => ME,
      'GET /themes': () => [],
      'GET /media': () => ({ items: [], next_cursor: null }),
      'POST /quizzes': () => makeQuiz({ id: 'new1' }),
      'GET /quizzes/new1': () => makeQuiz({ id: 'new1' }),
      'GET /quizzes/new1/questions': () => [],
    })
    const user = userEvent.setup()
    const { router } = renderStudio('/studio/quizzes/new')
    await user.click(await screen.findByRole('button', { name: 'Oluştur' }))
    expect(await screen.findByText('Formdaki hataları düzeltin.')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    await user.type(screen.getByLabelText(/Başlık \(Türkçe\)/), 'Yeni quiz')
    await user.click(screen.getByRole('button', { name: 'Oluştur' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/studio/quizzes/new1')
    })
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ title: { tr: 'Yeni quiz' }, theme_id: null, cover_asset_id: null })
  })
})

describe('hazır gruplar', () => {
  const competition = '/competitions/c1'
  const teamApi = (extra: Record<string, (c: Call) => unknown> = {}): Call[] =>
    mockApi({
      'GET /me': () => ME,
      [`GET ${competition}`]: () => ({ ...makeQuiz({ id: 'c1' }), stage_count: 0, tiebreak_quiz_id: null }),
      [`GET ${competition}/stages`]: () => [],
      'GET /quizzes': () => ({ items: [], next_cursor: null }),
      'GET /themes': () => [],
      'GET /media': () => ({ items: [], next_cursor: null }),
      [`GET ${competition}/teams`]: () => [makeTeam('t1', 'Kartallar', { join_code: 'abcd2345' }), makeTeam('t2', 'Kediler', { position: 1, join_code: 'mnpq3456' })],
      ...extra,
    })

  it('düzenleyici alt menülere bölünür: varsayılan Genel, sekme adresle ve ok tuşuyla değişir', async () => {
    teamApi()
    const user = userEvent.setup()
    const { router } = renderStudio(`/studio${competition}`)
    const general = await screen.findByRole('tab', { name: 'Genel' })
    expect(general).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('heading', { name: 'Hazır gruplar' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Hazır gruplar' }))
    expect(await screen.findByText('ABCD-2345')).toBeInTheDocument()
    expect(router.state.location.search).toBe('?bolum=gruplar')
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Genel' })).toHaveAttribute('aria-selected', 'true')
    expect(router.state.location.search).toBe('')
  })

  it('kodu ABCD-2345 biçiminde listeler; kodu yenileme onay ister', async () => {
    let code = 'abcd2345'
    const calls = teamApi({
      [`GET ${competition}/teams`]: () => [makeTeam('t1', 'Kartallar', { join_code: code }), makeTeam('t2', 'Kediler', { position: 1, join_code: 'mnpq3456' })],
      'POST /competition-teams/t1/rotate-code': () => {
        code = 'wxyz9876'
        return { join_code: code }
      },
    })
    const user = userEvent.setup()
    renderStudio(`/studio${competition}?bolum=gruplar`)
    expect(await screen.findByText('ABCD-2345')).toBeInTheDocument()
    const item = screen.getByRole('heading', { name: 'Kartallar' }).closest('li') as HTMLElement
    await user.click(within(item).getByRole('button', { name: 'Kodu yenile' }))
    expect(calls.some((c) => c.path.endsWith('rotate-code'))).toBe(false)
    await user.click(within(item).getByRole('button', { name: 'Evet, yenile' }))
    expect(await screen.findByText('WXYZ-9876')).toBeInTheDocument()
  })

  it('grup ekleme otomatik kimlikle POST /competitions/:id/teams gönderir', async () => {
    const calls = teamApi({ [`POST ${competition}/teams`]: () => makeTeam('t3', 'Aslanlar') })
    const user = userEvent.setup()
    renderStudio(`/studio${competition}?bolum=gruplar`)
    await user.click(await screen.findByRole('button', { name: 'Grup ekle' }))
    await user.type(screen.getByLabelText(/Grup adı \(Türkçe\)/), 'Aslanlar')
    await user.click(within(screen.getByRole('region', { name: 'Hazır gruplar' })).getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST')).toBe(true)
    })
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: { tr: 'Aslanlar' } })
  })

  it('gruplar Excel ile eklenir: önizleme, sonra içe aktarma', async () => {
    const calls = teamApi()
    vi.mocked(client.apiUpload).mockResolvedValue({ valid_count: 2, error_count: 0, errors: [] })
    const user = userEvent.setup()
    renderStudio(`/studio${competition}?bolum=gruplar`)
    await user.click(await screen.findByRole('button', { name: "Excel'den içe aktar" }))
    await user.upload(screen.getByLabelText('Excel ya da CSV dosyası'), new File(['a'], 'gruplar.xlsx'))
    await user.click(screen.getByRole('button', { name: 'Önizle' }))
    expect(await screen.findByText('Hata yok: 2 grup içe aktarılabilir.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'İçe aktar (2 grup)' }))
    expect(await screen.findByText('2 grup içe aktarıldı.')).toBeInTheDocument()
    expect(client.apiUpload).toHaveBeenLastCalledWith(`${competition}/teams/import`, expect.any(FormData), { auth: 'admin', query: { mode: 'commit' } })
    await waitFor(() => {
      expect(calls.filter((c) => c.method === 'GET' && c.path === `${competition}/teams`).length).toBeGreaterThan(1)
    })
  })

  it('sıralama tam grup listesini PUT eder', async () => {
    const calls = teamApi({ [`PUT ${competition}/teams/order`]: () => [] })
    const user = userEvent.setup()
    renderStudio(`/studio${competition}?bolum=gruplar`)
    await user.click(await screen.findByRole('button', { name: 'Kartallar grubunu aşağı taşı'.replace('Kartallar grubunu aşağı taşı', 'Kartallar grubunu aşağı taşı') }))
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ team_ids: ['t2', 't1'] })
    })
  })

  it('kart sayfası her grup için kod taşıyan kart çizer', async () => {
    teamApi()
    renderStudio(`/studio${competition}/teams/cards`)
    expect(await screen.findAllByTestId('team-card')).toHaveLength(2)
    expect(screen.getAllByTestId('card-code')[0]).toHaveTextContent('ABCD-2345')
  })

  it('kart sayfası: seçilen düzenle PDF, zip, tek kart görseli ve hazır mesaj', async () => {
    teamApi()
    const user = userEvent.setup()
    renderStudio(`/studio${competition}/teams/cards`)
    await user.click(await screen.findByRole('radio', { name: 'Sayfada 2 büyük kart' }))
    await user.click(screen.getByRole('button', { name: 'PDF indir' }))
    const cards = [expect.objectContaining({ number: 1, joinCode: 'abcd2345' }), expect.objectContaining({ number: 2 })]
    expect(joinCardsPdf).toHaveBeenCalledWith(cards, window.location.origin, 2)
    await user.click(screen.getByRole('button', { name: 'Tüm görseller (.zip)' }))
    await user.click(screen.getByRole('button', { name: 'Görseli indir: Kediler' }))
    expect(vi.mocked(client.saveBlob).mock.calls.map((c) => c[1])).toEqual([expect.stringMatching(/-grup-kartları\.pdf$/), expect.stringMatching(/-grup-kartları\.zip$/), 'kart.png'])
    await user.click(screen.getByRole('button', { name: 'Mesajı kopyala: Kartallar' }))
    expect(await screen.findByText('Mesaj kopyalandı.')).toBeInTheDocument()
    expect(await navigator.clipboard.readText()).toBe(`Kartallar grubunun yarışmaya giriş bağlantısı: ${window.location.origin}/play#c=ABCD-2345\nGrup kodu: ABCD-2345`)
  })

  it('kart üretilemezse hata yazar', async () => {
    teamApi()
    vi.mocked(joinCardsPdf).mockRejectedValueOnce(new Error('canvas'))
    const user = userEvent.setup()
    renderStudio(`/studio${competition}/teams/cards`)
    await user.click(await screen.findByRole('button', { name: 'PDF indir' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(client.saveBlob).not.toHaveBeenCalled()
  })
})

describe('oyun geçmişi ve sonuçlar', () => {
  const GAME = { id: 'g1', join_mode: 'teams', status: 'finished', started_at: '2026-12-01T10:00:00Z', finished_at: '2026-12-01T11:00:00Z', team_count: 2, stage_count: 1, winner: { name: { tr: 'Kartallar' } } }

  it('listeler; sonuçlar sıralama tablosunu ve Excel indirmesini gösterir', async () => {
    mockApi({
      'GET /me': () => ME,
      [`GET ${Q}`]: () => makeQuiz(),
      [`GET ${Q}/games`]: () => [GAME],
      'GET /games/g1/results': () => ({
        stages: [{ stage_id: 's1', position: 0, title: { tr: 'Final' }, status: 'completed', tie_resolution: null, ranking: [{ team_id: 't1', name: { tr: 'Kartallar' }, total: 30, correct_count: 3, rank: 1, status: 'active' }] }],
      }),
      'GET /games/g1/sessions': () => [{ id: 'se1', stage_id: 's1', status: 'finished', started_at: '2026-12-01T10:00:00Z', ended_at: null, question_count: 3 }],
    })
    vi.mocked(client.apiDownload).mockResolvedValue({ blob: new Blob(['x']), filename: 'sorla-g1-results.xlsx' })
    const user = userEvent.setup()
    renderStudio(`/studio/quizzes/${QUIZ_ID}/games`)
    expect(await screen.findByText('Kazanan: Kartallar')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Sonuçlar ve indirmeler/ }))
    const table = await screen.findByRole('table', { name: 'Final sıralaması' })
    expect(screen.getByRole('heading', { name: '1. Final' })).toBeInTheDocument()
    expect(within(table).getByText('Kartallar')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sonuçlar (Excel)' }))
    await waitFor(() => {
      expect(client.apiDownload).toHaveBeenCalledWith('/games/g1/results.xlsx?lang=tr', { auth: 'admin' })
    })
  })

  const FINDING = { stage_id: 's1', stage_position: 0, correct_letters: 'A', correct_value: null, teams: 5, avg_ms: 2000, top_wrong: null }
  const TEAMS = ['Kartallar', 'Şahinler', 'Doğanlar', 'Atmacalar', 'İğneler'].map((n, i) => ({
    team_id: `t${String(i + 1)}`, name: { tr: n }, color: 'g1', shape: 'circle', fill: 'solid', rank: i === 4 ? null : i + 1, total: 0, correct: 2, questions: 3, avg_ms: i === 0 ? 1250 : null,
    longest_streak: 2, knew_hardest: i === 0, status: i === 4 ? 'withdrawn' : 'active',
  }))
  const SUMMARY = {
    team_count: 4, correct: 9, possible: 15, teams: TEAMS,
    hardest: { ...FINDING, ordinal: 3, text: { tr: 'Zor **soru**' }, correct: 1, top_wrong: { option: 'C', count: 2 } },
    easiest: { ...FINDING, ordinal: 1, text: { tr: 'Kolay soru' }, correct: 5 },
    fastest: { team_id: 't1', avg_ms: 1250 },
    streak: { team_ids: ['t1', 't2', 't3', 't4'], length: 2 },
    views: ['hardest', 'fastest', 'streak'],
    versus_winners: [{ stage_id: 's1', stage_position: 0, ordinal: 2, text: { tr: 'En iyi oyun?' }, winner: { tr: 'Satranç' } }],
  }
  const openSummary = async (summary: unknown): Promise<void> => {
    mockApi({
      'GET /me': () => ME,
      [`GET ${Q}`]: () => makeQuiz(),
      [`GET ${Q}/games`]: () => [GAME],
      'GET /games/g1/results': () => ({ stages: [] }),
      'GET /games/g1/summary': () => ({ summary, title: { tr: 'Oyun' }, theme: null }),
      'GET /games/g1/sessions': () => [],
    })
    renderStudio(`/studio/quizzes/${QUIZ_ID}/games`)
    await userEvent.click(await screen.findByRole('button', { name: /Sonuçlar ve indirmeler/ }))
    await screen.findByText('Henüz sonuç yok.')
  }

  it('bitmiş oyunun özeti bulguları ve grup tablosunu gösterir', async () => {
    await openSummary(SUMMARY)
    const box = within(await screen.findByRole('region', { name: 'Özet' }))
    expect(box.getByText('"O mu bu mu" kazananı').parentElement).toHaveTextContent('Satranç2. soruEn iyi oyun?')
    expect(box.getByText('3. soru')).toBeInTheDocument()
    expect(box.getByText('5 gruptan 1 grup bildi')).toBeInTheDocument()
    expect(box.getByText('En çok seçilen yanlış şık: C (2 grup)')).toBeInTheDocument()
    expect(box.getByText('Herkes bildi')).toBeInTheDocument()
    expect(box.getByText('%60')).toBeInTheDocument()
    expect(box.getByText('Doğru cevapta ortalama 1,3 sn')).toBeInTheDocument()
    expect(box.getByText('Kartallar, Şahinler, Doğanlar +1')).toBeInTheDocument()
    const rows = within(box.getByRole('table', { name: 'Grup grup özet' })).getAllByRole('row')
    expect(rows[1]).toHaveTextContent('1KartallarEn zor soruyu bildi2/31,32Kart')
    expect(rows[5]).toHaveTextContent('–İğneler(çekildi)2/3–2Kart')
    await userEvent.click(box.getByRole('button', { name: 'Kartallar grup kartını indir' }))
    await waitFor(() => { expect(client.saveBlob).toHaveBeenCalledTimes(1); })
    await userEvent.click(screen.getByRole('button', { name: 'Oyun kartını indir' }))
    await waitFor(() => { expect(client.saveBlob).toHaveBeenCalledTimes(2); })
    expect(vi.mocked(renderCard).mock.calls.map(([c]) => [c.kind, c.title])).toEqual([['team', 'Oyun'], ['game', 'Oyun']])
  })

  it('herkes her soruyu bildiyse en zor soru yazmaz; olmayan bulgular gizlenir', async () => {
    const q = { ...FINDING, ordinal: 1, text: { tr: 'Tek soru' }, correct: 5 }
    await openSummary({ ...SUMMARY, hardest: q, easiest: q, fastest: null, streak: { team_ids: ['t1'], length: 1 } })
    const box = within(await screen.findByRole('region', { name: 'Özet' }))
    expect(box.getByText('En kolay soru')).toBeInTheDocument()
    for (const gone of ['En zor soru', 'En zor soruyu bildi', 'En hızlı grup', 'En uzun doğru serisi']) expect(box.queryByText(gone)).not.toBeInTheDocument()
  })

  it('yalnız oylamadan oluşan oyunda kazanan yazar; puan tablosu ve kartlar yoktur', async () => {
    await openSummary({ ...SUMMARY, correct: 0, possible: 0, hardest: null, easiest: null, fastest: null, streak: null, views: [] })
    const box = within(await screen.findByRole('region', { name: 'Özet' }))
    expect(box.getByText('Satranç')).toBeInTheDocument()
    expect(box.queryByRole('table')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Oyun kartını indir' })).toBeNull()
  })

  it('özet yoksa (son etap bitmedi) bölüm çıkmaz', async () => {
    await openSummary(null)
    expect(screen.queryByRole('region', { name: 'Özet' })).not.toBeInTheDocument()
  })

  it('açık oyun: host oturumları listelenir ve çıkarılır; bitir onay ister', async () => {
    const calls = mockApi({
      'GET /me': () => ME,
      [`GET ${Q}`]: () => makeQuiz({ open_game_id: 'g2' }),
      [`GET ${Q}/games`]: () => [{ ...GAME, id: 'g2', status: 'open', finished_at: null, winner: null }],
      'GET /games/g2/results': () => ({ stages: [] }),
      'GET /games/g2/sessions': () => [],
      'GET /games/g2/host-sessions': () => [{ id: 'h1', label: null, origin: 'pair', created_at: '', last_seen_at: '2026-12-01T10:00:00Z', expires_at: '', connected: true }],
      'DELETE /games/g2/host-sessions/h1': () => ({}),
      'POST /games/g2/finish': () => ({}),
    })
    const user = userEvent.setup()
    renderStudio(`/studio/quizzes/${QUIZ_ID}/games`)
    await user.click(await screen.findByRole('button', { name: /Sonuçlar ve indirmeler/ }))
    await user.click(await screen.findByRole('button', { name: 'Telefon host oturumunu çıkar' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'DELETE' && c.path === '/games/g2/host-sessions/h1')).toBe(true)
    })
    await user.click(screen.getByRole('button', { name: 'Bitir' }))
    expect(calls.some((c) => c.path === '/games/g2/finish')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Evet, bitir' }))
    await waitFor(() => {
      expect(calls.some((c) => c.path === '/games/g2/finish')).toBe(true)
    })
  })

  it('oturum açıkken bitirme session_open hatasını çevirir', async () => {
    mockApi({
      'GET /me': () => ME,
      [`GET ${Q}`]: () => makeQuiz({ open_game_id: 'g2' }),
      [`GET ${Q}/games`]: () => [{ ...GAME, id: 'g2', status: 'open', finished_at: null, winner: null }],
      'POST /games/g2/finish': () => {
        throw new ApiError('session_open', 409)
      },
    })
    const user = userEvent.setup()
    renderStudio(`/studio/quizzes/${QUIZ_ID}/games`)
    await user.click(await screen.findByRole('button', { name: 'Bitir' }))
    await user.click(screen.getByRole('button', { name: 'Evet, bitir' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})

describe('quiz ayarları', () => {
  const URL = `/studio/quizzes/${QUIZ_ID}/settings`
  const TITLE = 'Başlık (Türkçe) (zorunlu)'
  const setup = (patch: (body: unknown) => unknown) =>
    mockApi({
      'GET /me': () => ME,
      'GET /themes': () => [],
      'GET /media': () => ({ items: [], next_cursor: null }),
      'GET /quizzes': () => ({ items: [], next_cursor: null }),
      [`GET ${Q}`]: () => makeQuiz(),
      [`GET ${Q}/questions`]: () => [makeQuestion('q1', 'Soru')],
      [`PATCH ${Q}`]: ({ body }) => patch(body),
    })
  const patches = (calls: ReturnType<typeof setup>) => calls.filter((c) => c.method === 'PATCH')

  it('değişiklik düğmesiz kaydedilir; yazarken tek istek gider', async () => {
    const calls = setup((body) => makeQuiz(body as object))
    const user = userEvent.setup()
    renderStudio(URL)
    const title = await screen.findByLabelText(TITLE)
    expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull()
    expect(screen.getByText('Değişiklikler kendiliğinden kaydedilir.')).toBeInTheDocument()
    await user.type(title, ' 2')
    expect(patches(calls)).toHaveLength(0)
    expect(await screen.findByText('Kaydedildi', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(patches(calls).map((c) => c.body)).toEqual([expect.objectContaining({ title: { tr: 'Okullar Quizi 2', en: 'Schools Quiz' } })])
  })

  it('boş zorunlu başlık yazılmaz; ayrılırken sorulur', async () => {
    const calls = setup(() => makeQuiz())
    const user = userEvent.setup()
    const { router } = renderStudio(URL)
    await user.clear(await screen.findByLabelText(TITLE))
    await user.tab()
    expect(screen.getByText('Kayıt için eksik alanları tamamlayın')).toBeInTheDocument()
    void router.navigate('/studio/quizzes')
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
    expect(patches(calls)).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Ayrıl, değişiklikleri at' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/studio/quizzes')
    })
  })

  it('hemen ayrılınca bekleyen değişiklik önce yazılır, soru sorulmaz', async () => {
    const calls = setup((body) => makeQuiz(body as object))
    const user = userEvent.setup()
    const { router } = renderStudio(URL)
    await user.type(await screen.findByLabelText(TITLE), '!')
    void router.navigate('/studio/quizzes')
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/studio/quizzes')
    })
    expect(patches(calls)).toHaveLength(1)
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('kayıt sürerken yazılan da gider', async () => {
    const release: (() => void)[] = []
    const calls = setup((body) => new Promise((resolve) => release.push(() => { resolve(makeQuiz(body as object)) })))
    const user = userEvent.setup()
    renderStudio(URL)
    const title = await screen.findByLabelText(TITLE)
    await user.type(title, 'A')
    await user.tab()
    await user.type(title, 'B')
    await user.tab()
    expect(patches(calls)).toHaveLength(1)
    release[0]?.()
    await waitFor(() => {
      expect(patches(calls)).toHaveLength(2)
    })
    release[1]?.()
    expect(await screen.findByText('Kaydedildi')).toBeInTheDocument()
    expect(patches(calls)[1]?.body).toMatchObject({ title: { tr: 'Okullar QuiziAB' } })
  })

  it('hata görünür, "Yeniden dene" yazar', async () => {
    let fail = true
    const calls = setup((body) => {
      if (fail) throw new client.ApiError('internal_error', 500)
      return makeQuiz(body as object)
    })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.type(await screen.findByLabelText(TITLE), '!')
    await user.tab()
    const retry = await screen.findByRole('button', { name: 'Yeniden dene' })
    expect(screen.getByText(/^Kaydedilemedi/)).toBeInTheDocument()
    fail = false
    await user.click(retry)
    expect(await screen.findByText('Kaydedildi')).toBeInTheDocument()
    expect(patches(calls).length).toBeGreaterThanOrEqual(2)
  })

  it('silme başlık yazdırır; eşleşince DELETE confirm_title ile gider ve kütüphaneye döner', async () => {
    const calls = mockApi({
      'GET /me': () => ME,
      'GET /themes': () => [],
      'GET /media': () => ({ items: [], next_cursor: null }),
      [`GET ${Q}`]: () => makeQuiz(),
      [`DELETE ${Q}`]: () => ({}),
      'GET /quizzes': () => ({ items: [], next_cursor: null }),
    })
    const user = userEvent.setup()
    const { router } = renderStudio(`/studio/quizzes/${QUIZ_ID}/settings`)
    const input = await screen.findByLabelText('Onaylamak için quiz başlığını yazın: Okullar Quizi')
    const del = screen.getByRole('button', { name: 'Kalıcı olarak sil' })
    expect(del).toBeDisabled()
    await user.type(input, 'Okullar Quizi')
    await user.click(del)
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/studio/quizzes')
    })
    expect(calls.find((c) => c.method === 'DELETE')?.body).toEqual({ confirm_title: 'Okullar Quizi' })
  })

  it('açık oyunu olan quiz silinemez (alan kapalı)', async () => {
    mockApi({
      'GET /me': () => ME,
      'GET /themes': () => [],
      'GET /media': () => ({ items: [], next_cursor: null }),
      [`GET ${Q}`]: () => makeQuiz({ open_game_id: 'g1' }),
    })
    renderStudio(`/studio/quizzes/${QUIZ_ID}/settings`)
    expect(await screen.findByLabelText(/Onaylamak için quiz başlığını yazın/)).toBeDisabled()
  })
})

describe('Excel içe aktarma', () => {
  it('önizleme quiz uçuna yüklenir ve rapor gösterilir', async () => {
    mockApi({
      'GET /me': () => ME,
      [`GET ${Q}`]: () => makeQuiz(),
      [`GET ${Q}/questions`]: () => [makeQuestion('q1', 'Soru')],
    })
    vi.mocked(client.apiUpload).mockResolvedValue({ valid_count: 2, error_count: 0, errors: [] })
    const user = userEvent.setup()
    renderStudio(`/studio/quizzes/${QUIZ_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Başka ekleme yolları' }))
    await user.click(screen.getByRole('menuitem', { name: "Excel'den içe aktar" }))
    await user.upload(screen.getByLabelText('Excel ya da CSV dosyası'), new File(['a'], 'sorular.xlsx'))
    await user.click(within(screen.getByRole('region', { name: "Excel'den içe aktar" })).getByRole('button', { name: 'Önizle' }))
    await waitFor(() => {
      expect(client.apiUpload).toHaveBeenCalledWith(`${Q}/questions/import`, expect.any(FormData), { auth: 'admin', query: { mode: 'preview' } })
    })
    expect(await screen.findByText('Hata yok: 2 soru içe aktarılabilir.')).toBeInTheDocument()

    vi.mocked(client.apiUpload).mockResolvedValue({ valid_count: 0, error_count: 1, errors: [{ sheet: 'English', row: 4, column: 'No', code: 'unmatched_number' }] })
    await user.click(within(screen.getByRole('region', { name: "Excel'den içe aktar" })).getByRole('button', { name: 'Önizle' }))
    expect(await screen.findByRole('row', { name: 'English 4 No Ana sayfada bu numarada bir soru yok.' })).toBeInTheDocument()
  })
})

describe('metin yapıştırma', () => {
  it('tam sorular içe aktarma ucuna gider; eksik soru pencerede kalır, tamamlanınca eklenir', async () => {
    mockApi({
      'GET /me': () => ME,
      [`GET ${Q}`]: () => makeQuiz(),
      [`GET ${Q}/questions`]: () => [makeQuestion('q1', 'Soru'), makeQuestion('q2', 'Başkent?')],
    })
    vi.mocked(client.apiUpload).mockResolvedValue({ valid_count: 1, error_count: 0, errors: [], imported_count: 1, question_ids: ['q2'] })
    const user = userEvent.setup()
    renderStudio(`/studio/quizzes/${QUIZ_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Başka ekleme yolları' }))
    await user.click(screen.getByRole('menuitem', { name: 'Metin yapıştır' }))
    const dialog = screen.getByRole('dialog', { name: 'Metin yapıştır' })
    await user.click(within(dialog).getByLabelText('Metin'))
    await user.paste('1. Başkent?\nA) İzmir\nB) Ankara\nCevap: B\n2. Renk?\nA) Mavi\nB) Sarı')
    expect(within(dialog).getByText('2 soru bulundu, 1 tanesi eksik')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: '1 soruyu ekle' }))
    expect(await within(dialog).findByText('1 soru bulundu, 1 tanesi eksik')).toBeInTheDocument()
    const form = vi.mocked(client.apiUpload).mock.calls[0]?.[1] as FormData
    expect(await (form.get('file') as File).text()).toMatch(/\n"Başkent\?","İzmir","Ankara",.*,B$/)
    expect(within(dialog).getByRole('button', { name: 'Ekle' })).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: /Sarı/ }))
    await user.click(within(dialog).getByRole('button', { name: '1 soruyu ekle' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)')).toHaveValue('Başkent?')
  })
})

describe('yedekten yükleme', () => {
  it('zip yüklenir, yeni quiz açılır ve eksikler bildirilir', async () => {
    mockApi({
      'GET /me': () => ME,
      'GET /quizzes': () => ({ items: [], next_cursor: null }),
      [`GET ${Q}`]: () => makeQuiz(),
      [`GET ${Q}/questions`]: () => [makeQuestion('q1', 'Soru')],
    })
    vi.mocked(client.apiUpload).mockResolvedValue({ quiz_id: QUIZ_ID, missing_media: 2, missing_theme: 'Okul' })
    const user = userEvent.setup()
    renderStudio('/studio/quizzes')
    await user.upload(await screen.findByLabelText('Quiz yedeği (.zip)'), new File(['a'], 'yedek.zip'))
    expect(await screen.findByText(/2 görsel ya da ses yedekte bulunamadı\. “Okul” teması/)).toBeInTheDocument()
    expect(client.apiUpload).toHaveBeenCalledWith('/quizzes/restore', expect.any(FormData), { auth: 'admin' })
    expect(await screen.findByRole('button', { name: 'Başka ekleme yolları' })).toBeInTheDocument()
  })
})
