import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { saveBlob } from '@/api/client'
import type { GameSummary, TeamFinding } from '@/api/types'
import i18n from '@/i18n'

import { gameCard, studioTeamCard, teamCard, type TeamCardSpec } from './cardSpec'
import { fitText } from './fitText'
import { renderCard } from './renderCard'
import { ShareCardButton } from './ShareCardButton'

vi.mock('@/api/client', async (orig) => ({ ...(await orig<typeof import('@/api/client')>()), saveBlob: vi.fn() }))
vi.mock('./renderCard', () => ({ renderCard: vi.fn() }))

const t = i18n.getFixedT('tr', 'common')
/** Her harf puntonun yarısı kadar geniş. */
const measure = (s: string, size: number): number => Array.from(s).length * size * 0.5

describe('fitText', () => {
  it('sığan ilk puntoyu seçer, gerekirse satıra böler', () => {
    expect(fitText(measure, 'Iğdır Şahinleri', 400, 1, [80, 50, 40])).toEqual({ size: 50, lines: ['Iğdır Şahinleri'] })
    expect(fitText(measure, 'Iğdır Şahinleri', 400, 2, [80, 50])).toEqual({ size: 80, lines: ['Iğdır', 'Şahinleri'] })
  })

  it('en küçük puntoda da sığmayan ad kısalır; boşluksuz uzun ad bölünür', () => {
    for (const name of ['ÇĞİÖŞÜçğıöşü'.repeat(8), 'Çok uzun '.repeat(20), '😀'.repeat(60)]) {
      const { size, lines } = fitText(measure, name, 400, 2, [60, 40])
      expect(size).toBe(40)
      expect(lines).toHaveLength(2)
      expect(lines[1]).toMatch(/…$/)
      for (const l of lines) expect(measure(l, size)).toBeLessThanOrEqual(400)
    }
  })

  it('boş metin tek boş satırdır', () => {
    expect(fitText(measure, '', 400, 2, [40])).toEqual({ size: 40, lines: [''] })
  })
})

const row = (i: number, over: Partial<TeamFinding> = {}): TeamFinding => ({
  team_id: `t${String(i)}`, name: { tr: `Şampiyon ${String(i)}` }, color: 'g1', shape: 'circle', fill: 'solid', rank: i, total: 1000 - i,
  correct: 2, questions: 3, avg_ms: null, longest_streak: 2, knew_hardest: false, status: 'active', ...over,
})
const summary = (teams: TeamFinding[]): GameSummary => ({
  team_count: teams.length, correct: 1, possible: 2, easiest: null, fastest: null, streak: null, views: [], teams, versus_winners: [],
  hardest: { stage_id: 's', stage_position: 1, ordinal: 7, text: { tr: 'GİZLİ SORU' }, correct_letters: 'A', correct_value: null, correct: 3, teams: 100, avg_ms: null, top_wrong: null },
})
const input = (s: GameSummary) => ({ title: 'Iğdır Bilgi Şöleni', finishedAt: '2026-12-19T10:00:00Z', summary: s, nameOf: (r: TeamFinding) => r.name.tr ?? '' })

describe('kart içeriği', () => {
  it('100 gruplu oyun kartı yalnız ilk üçü yazar; soru metni yoktur', () => {
    const spec = gameCard(t, 'tr', { ...input(summary(Array.from({ length: 100 }, (_, i) => row(i + 1)))), multiStage: true })
    expect(spec.rows.map((r) => r.rank)).toEqual(['1', '2', '3'])
    expect(spec.footer).toEqual(['100 grup', 'En zor soru: 2. etap, 7. soru'])
    expect(spec.date).toBe('19 Aralık 2026')
    expect(JSON.stringify(spec)).not.toContain('GİZLİ')
  })

  it('eşitlikte karta sığmayan gruplar sayıyla yazılır', () => {
    const spec = gameCard(t, 'tr', { ...input(summary([1, 1, 1, 1, 5].map((rank, i) => row(i + 1, { rank })))), multiStage: false })
    expect(spec.rows).toHaveLength(3)
    expect(spec.footer.slice(0, 2)).toEqual(['5 grup', 'eşit sırada +1 grup'])
  })

  it('grup kartı: sıra, sayılar ve övgü; çekilen grupta sıra yok', () => {
    const c = input(summary([]))
    const spec = studioTeamCard(t, 'tr', c, row(3, { knew_hardest: true, total: 1250 }))
    expect(spec).toMatchObject({ rank: '3. / 0', praise: 'En zor soruyu bilen 3 gruptan biri', fileName: 'sorla-şampiyon-3.png' })
    expect(spec.stats.map((s) => s.value)).toEqual(['1.250', '2/3', '2'])
    expect(JSON.stringify(spec)).not.toContain('GİZLİ')
    expect(studioTeamCard(t, 'tr', c, row(3, { rank: null }))).toMatchObject({ rank: null, praise: null })
  })
})

describe('ShareCardButton', () => {
  const file = new File(['x'], 'sorla-a.png', { type: 'image/png' })
  const spec: TeamCardSpec = teamCard(t, 'tr', {
    title: 'Q', finishedAt: null, teamCount: 2, team: { name: 'A', color: 'g1', shape: 'circle', fill: 'solid' },
    rank: 1, total: 1, correct: 1, questions: 1, streak: 1, hardestKnownBy: null,
  })
  const share = vi.fn<(d: ShareData) => Promise<void>>()
  const phone = (can: boolean): void => {
    vi.stubGlobal('matchMedia', () => ({ matches: can }))
    Object.assign(navigator, { share, canShare: () => can })
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    await i18n.changeLanguage('tr')
    vi.mocked(renderCard).mockResolvedValue(file)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(navigator, 'share')
    Reflect.deleteProperty(navigator, 'canShare')
  })

  it('telefonda paylaşma menüsünü açar; vazgeçince dosya inmez', async () => {
    phone(true)
    share.mockRejectedValue(new DOMException('vazgeçildi', 'AbortError'))
    render(<ShareCardButton spec={spec} theme={undefined} />)
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Kartı paylaş' })).toBeEnabled(); })
    await userEvent.click(screen.getByRole('button'))
    expect(share).toHaveBeenCalledWith({ files: [file] })
    expect(saveBlob).not.toHaveBeenCalled()
  })

  it('menü açılamazsa ya da desteklenmiyorsa kart iner', async () => {
    phone(true)
    share.mockRejectedValue(new DOMException('izin yok', 'NotAllowedError'))
    const { unmount } = render(<ShareCardButton spec={spec} theme={undefined} />)
    await waitFor(() => { expect(screen.getByRole('button')).toBeEnabled(); })
    await userEvent.click(screen.getByRole('button'))
    await waitFor(() => { expect(saveBlob).toHaveBeenCalledTimes(1); })
    unmount()
    phone(false)
    render(<ShareCardButton spec={spec} theme={undefined} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Kartı indir' }))
    await waitFor(() => { expect(saveBlob).toHaveBeenCalledTimes(2); })
    expect(share).toHaveBeenCalledTimes(1)
  })

  it('aynı içerikle yeniden gelen durum kartı yeniden çizmez; çizilemezse hata yazar', async () => {
    phone(false)
    const { rerender } = render(<ShareCardButton spec={spec} theme={undefined} />)
    await screen.findByRole('button', { name: 'Kartı indir' })
    rerender(<ShareCardButton spec={{ ...spec }} theme={undefined} />)
    expect(renderCard).toHaveBeenCalledTimes(1)
    vi.mocked(renderCard).mockRejectedValue(new Error('canvas'))
    rerender(<ShareCardButton spec={{ ...spec, title: 'Yeni' }} theme={undefined} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Sonuç kartı oluşturulamadı.')
  })
})
