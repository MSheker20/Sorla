import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { LockedQuiz, QuizReport, RemovedQuiz, ReportedQuiz } from '@/api/types'

import { ME, mockApi, renderStudio, type Handler } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn() }
})

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
})
afterEach(() => {
  clearSession('admin')
})

const report = (over: Partial<QuizReport> = {}): QuizReport => ({ reason: 'copyright', note: 'Sayfa 3', created_at: '2026-12-20T10:00:00Z', outcome: null, ...over })
const reported = (over: Partial<ReportedQuiz> = {}): ReportedQuiz => ({ quiz_id: 'q1', title: { tr: 'Eski başlık' }, default_locale: 'tr', share_suspended_until: null, mine: false, account_name: 'Bilgi Kulübü', visible: true, locked: false, report_count: 1, reports: [report()], ...over })
const REMOVED: RemovedQuiz = { quiz_id: 'q2', title: { tr: 'Şarkılar' }, default_locale: 'en', confirm_title: 'Songs', account_name: 'Kulüp', removed_at: '2026-12-21T10:00:00Z', removed_by_name: 'Yönetici', reason: 'spam', note: 'Tekrar etmesin' }
const LOCKED: LockedQuiz = {
  id: 'q2', title: { en: 'Songs', tr: 'Şarkılar' }, account_name: 'Kulüp', category: 'music', audience: 'adult', content_locales: ['en', 'tr'], default_locale: 'en', question_count: 1, copy_count: 0,
  cover_url: null, first_question: null, theme_id: null, shared_at: '2026-12-01T10:00:00Z', mine: false, description: {}, slides: [], media_bytes: 0, added_media: [], has_custom_theme: false,
  questions: [{ id: 's1', position: 0, type: 'multiple_choice', text: { tr: 'Hangisi?' }, passage: {}, time_limit_sec: 20, points: 10, image_url: null, theme_id: null, audio_url: null, video: null, options: [{ id: 'a', position: 0, text: { tr: 'Bir' }, audio_url: null }] }],
  answers: [{ question_id: 's1', correct_option_ids: ['a'], correct_value: null, explanation: {} }],
}

const api = (me: object, more: Record<string, Handler>): ReturnType<typeof mockApi> => mockApi({ 'GET /me': () => ({ ...ME, ...me }), ...more })
const MOD = { duty: 'moderator' }
const OWNER = { is_platform_owner: true }

describe('Moderatör', () => {
  it('yalnız bildirimleri görür; silme ve hesap uçlarına dokunmaz', async () => {
    const calls = api(MOD, { 'GET /moderation/reports': () => ({ items: [reported()], next_cursor: null }) })
    renderStudio('/studio/admin')
    const list = await screen.findByRole('list', { name: 'Bildirilen quizler' })
    expect(list).toHaveTextContent('Telif hakkı: Sayfa 3')
    expect(within(list).getByRole('link', { name: 'Eski başlık: quizi incele' })).toHaveAttribute('href', '/studio/explore/q1')
    expect(screen.queryByRole('tab')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Tamamen sil' })).toBeNull()
    expect(calls.some((c) => c.path.startsWith('/admin'))).toBe(false)
    await userEvent.click(screen.getByRole('button', { name: 'Hesap' }))
    expect(screen.getByRole('link', { name: 'Yönetim' })).toBeInTheDocument()
  })

  it('kendi quizinin bildirimini kapatamaz; kısıtlı hesabın bitiş tarihini görür', async () => {
    api(MOD, {
      'GET /moderation/reports': () => ({ items: [reported({ mine: true }), reported({ quiz_id: 'q3', visible: false, share_suspended_until: '2027-01-02T10:00:00Z' })], next_cursor: null }),
    })
    renderStudio('/studio/admin')
    const rows = [...(await screen.findByRole('list', { name: 'Bildirilen quizler' })).children] as HTMLElement[]
    const [own, other] = rows as [HTMLElement, HTMLElement]
    expect(own).toHaveTextContent('Bu sizin quiziniz')
    expect(within(own).getAllByRole('button').map((b) => b.textContent)).toEqual(['Keşfet’ten kaldır'])
    expect(other).toHaveTextContent(/paylaşması 2 Oca 2027.* tarihine kadar kapalı/)
    expect(within(other).getByRole('button', { name: 'Bildirimi kapat' })).toBeInTheDocument()
  })

  it('bildirimi kapatır; satır gidince odak başlığa geçer', async () => {
    let items = [reported()]
    api(MOD, {
      'GET /moderation/reports': () => ({ items, next_cursor: null }),
      'POST /moderation/quizzes/q1/dismiss-reports': () => {
        items = []
        return {}
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/admin')
    await user.click(await screen.findByRole('button', { name: 'Bildirimi kapat' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Bildirimi kapat' }))
    expect(await screen.findByText('Burada bildirim yok.')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Bildirilen quizler' })).toHaveFocus()
    })
  })

  it('paylaşmayı süreli kapatır; hata pencereyi ve girilenleri silmez', async () => {
    let fail = true
    const calls = api(MOD, {
      'GET /moderation/reports': () => ({ items: [reported()], next_cursor: null }),
      'POST /moderation/quizzes/q1/suspend-sharing': () => {
        if (fail) throw new ApiError('suspension_longer', 409)
        return { expires_at: '2027-01-25T10:00:00Z' }
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/admin')
    await user.click(await screen.findByRole('button', { name: 'Paylaşmasını kapat' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Hesap sahibi görür.')
    await user.click(within(dialog).getByRole('radio', { name: /30 gün/ }))
    await user.type(within(dialog).getByLabelText('Sebep (isteğe bağlı)'), 'Reklam')
    await user.click(within(dialog).getByRole('button', { name: 'Paylaşmasını kapat' }))
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
    expect(within(dialog).getByRole('radio', { name: /30 gün/ })).toBeChecked()
    fail = false
    await user.click(within(dialog).getByRole('button', { name: 'Paylaşmasını kapat' }))
    expect(await screen.findByText('Hesabın paylaşması kapatıldı.')).toBeInTheDocument()
    expect(calls.filter((c) => c.method === 'POST').at(-1)?.body).toEqual({ days: 30, reason: 'Reklam' })
  })
})

describe('Site sahibi', () => {
  it('bildireni görür; kapatılanlarda sonuç yazar, işlem düğmesi yoktur', async () => {
    api(OWNER, {
      'GET /admin/accounts': () => [],
      'GET /moderation/reports': ({ query }) => ({ items: [query?.status === 'closed' ? reported({ reports: [report({ outcome: 'removed' })], locked: true, visible: false }) : reported({ reports: [report({ reporter_name: 'Deniz Okulu' })], report_count: 60, mine: true })], next_cursor: null }),
    })
    const user = userEvent.setup()
    renderStudio('/studio/admin')
    await user.click(await screen.findByRole('tab', { name: 'Bildirilenler' }))
    expect(await screen.findByText(/Deniz Okulu/)).toBeInTheDocument()
    // Site sahibi kendi quizinin bildirimini kapatabilir; silinemeyen quizde (güncel ad yok) silme sunulmaz.
    expect(screen.getByRole('button', { name: 'Bildirimi kapat' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Tamamen sil' })).toBeNull()
    expect(screen.getByText('Son 1 bildirim gösteriliyor; toplam 60.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Kapatılan' }))
    expect(await screen.findByText(/quiz kaldırıldı/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Keşfet’ten kaldır' })).toBeNull()
  })

  it('silme, varsayılan dildeki şimdiki başlığı ve sebebi ister', async () => {
    const calls = api(OWNER, {
      'GET /admin/accounts': () => [],
      'GET /admin/explore/removed': () => ({ items: [REMOVED], next_cursor: null }),
      'DELETE /admin/quizzes/q2': () => ({}),
    })
    const user = userEvent.setup()
    renderStudio('/studio/admin?bolum=kaldirilanlar')
    const list = await screen.findByRole('list', { name: 'Keşfet’ten kaldırılanlar' })
    expect(list).toHaveTextContent('Sebep: Reklam/spam')
    expect(list).toHaveTextContent('Kaldıran: Yönetici')
    expect(list).toHaveTextContent('Not: Tekrar etmesin')
    await user.click(within(list).getByRole('button', { name: 'Tamamen sil' }))
    const dialog = screen.getByRole('dialog', { name: 'Quizi tamamen sil' })
    const submit = within(dialog).getByRole('button', { name: 'Tamamen sil' })
    await user.type(await within(dialog).findByLabelText('Onaylamak için quiz adını yazın: Songs'), 'Songs')
    expect(submit).toBeDisabled()
    await user.click(within(dialog).getByRole('radio', { name: 'Diğer' }))
    await user.click(submit)
    expect(await screen.findByText('Quiz tamamen silindi.')).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'DELETE')?.body).toEqual({ confirm_title: 'Songs', reason: 'other' })
  })

  it('kaldırılmış quizi cevaplarıyla inceler; kilit açılınca sayfa bunu söyler', async () => {
    let locked = true
    api(OWNER, {
      'GET /admin/quizzes/q2': () => {
        if (!locked) throw new ApiError('not_found', 404)
        return LOCKED
      },
      'POST /admin/quizzes/q2/unlock': () => {
        locked = false
        return {}
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/admin/quizzes/q2')
    expect(await screen.findByText('Doğru')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Kilidi aç' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kilidi aç' }))
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Bu quiz artık kaldırılanlar arasında değil.' })).toHaveFocus()
    })
  })
})
