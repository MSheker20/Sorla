import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { clearSession, setSession } from '@/api/session'
import { createI18n, loadStudioNamespace } from '@/i18n'

import { notificationText } from './notificationText'
import { ME, mockApi, renderStudio } from './studioTestUtils'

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

const at = '2026-12-20T10:00:00Z'
const note = (id: number, kind: string, data: unknown) => ({ id, kind, data, created_at: at, read_at: null })

describe('bildirim zili', () => {
  it('açılış hepsini okundu yapar, yeniler o açılışta işaretli kalır, sonraki sayfaya taşınır', async () => {
    let unread = 3
    const calls = mockApi({
      'GET /me': () => ME,
      'GET /me/notifications': ({ query }) =>
        query?.limit === 1
          ? { items: [], next_cursor: null, unread }
          : query?.cursor === undefined
            ? { items: [note(9, 'quiz_copied', { quiz_id: 'q1', quiz_title: { tr: 'Tarih' }, count: 3 }), note(8, 'yepyeni_tur', null)], next_cursor: '8', unread }
            : { items: [note(7, 'plan_changed', { from: 'limited', to: 'trusted' }), note(6, 'report_reviewed', { quiz_title: { tr: 'Futbol' } })], next_cursor: null, unread },
      'POST /me/notifications/read': () => {
        unread = 0
        return {}
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/account')
    const bell = (await screen.findAllByRole('button', { name: 'Bildirimler, 3 okunmamış' }))[0]
    if (bell === undefined) throw new Error('zil yok')
    await user.click(bell)
    const panel = await screen.findByRole('group', { name: 'Bildirimler' })
    expect(await within(panel).findByRole('link', { name: /Yeni: Tarih quizinizi 3 hesap ekledi/ })).toHaveAttribute('href', '/studio/explore/q1')
    expect(within(panel).getByText('Yeni bir bildiriminiz var')).toBeInTheDocument()
    await waitFor(() => {
      expect(bell).toHaveAccessibleName('Bildirimler')
    })
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([{ up_to_id: 9 }])
    await user.click(within(panel).getByRole('button', { name: 'Daha eskiler' }))
    expect(await within(panel).findByRole('link', { name: /Yeni: Paketiniz Güvenilir oldu.*Sorla ekibi/ })).toBeInTheDocument()
    expect(within(panel).getByText('Bildirdiğiniz quiz incelendi')).not.toHaveClass('font-bold')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('group', { name: 'Bildirimler' })).toBeNull()
    expect(bell).toHaveFocus()
  })
})

describe('bildirim metni', () => {
  it('her türün TR ve EN metni vardır; bozuk veri hata vermez', async () => {
    await loadStudioNamespace()
    const i18n = createI18n()
    const quiz = { quiz_id: 'q', quiz_title: { tr: 'Tarih', en: 'History' }, reason: 'copyright', note: 'Görsel', count: 1 }
    const on = { value: 1, expires_at: null }
    const cases: [string, unknown][] = [
      ['name_changed', { from: 'A', to: 'B' }],
      ['duty_changed', { from: 'member', to: 'moderator' }],
      ['plan_changed', { from: 'limited', to: 'standard' }],
      ...['explore', 'share', 'media_quota_mb', 'open_games', 'teams_per_game'].flatMap((capability): [string, unknown][] => [
        ['override_set', { capability, from: null, to: on }],
        ['override_removed', { capability, from: on, to: null }],
        ['override_expired', { capability, from: on, to: null }],
      ]),
      ['override_set', { capability: 'open_games', from: null, to: { value: null, expires_at: null } }],
      ...['quiz_removed', 'quiz_unlocked', 'quiz_deleted', 'report_reviewed', 'quiz_copied'].map((k): [string, unknown] => [k, quiz]),
      ['account_requested', { request_id: 'r1' }],
      ...['feedback_received', 'feedback_resolved'].flatMap((k) => ['bug', 'idea', 'other'].map((topic): [string, unknown] => [k, { kind: topic, account_name: 'Okul', excerpt: 'Kaydet' }])),
    ]
    for (const lang of ['tr', 'en']) {
      await i18n.changeLanguage(lang)
      const generic = notificationText(i18n, { kind: 'x', data: {} }).title
      for (const [kind, data] of cases) {
        const { title, detail } = notificationText(i18n, { kind, data: data as Record<string, unknown> })
        expect(title, kind).not.toBe(generic)
        expect(`${title}|${detail}`, kind).not.toMatch(/notify\.|explore\.|limits\.|\{\{|undefined/)
        expect(() => notificationText(i18n, { kind, data: null as never })).not.toThrow()
      }
    }
    await i18n.changeLanguage('tr')
    expect(notificationText(i18n, { kind: 'account_requested', data: { request_id: 'r1' } })).toEqual({ title: 'Yeni hesap isteği', detail: '', to: '/studio/admin?bolum=istekler', team: false })
    expect(notificationText(i18n, { kind: 'feedback_received', data: { kind: 'bug', account_name: 'Okul' } })).toEqual({ title: 'Yeni geri bildirim: Hata', detail: 'Okul', to: '/studio/admin?bolum=geri-bildirim', team: false })
    expect(notificationText(i18n, { kind: 'feedback_resolved', data: { kind: 'bug', excerpt: 'Kaydet' } })).toEqual({ title: 'Bildirdiğiniz hata çözüldü', detail: 'Kaydet', team: true })
    expect(notificationText(i18n, { kind: 'quiz_removed', data: quiz })).toEqual({ title: 'Quiziniz Keşfet’ten kaldırıldı', detail: 'Tarih · Sebep: Telif hakkı · Görsel', to: '/studio/quizzes/q/settings', team: true })
    expect(notificationText(i18n, { kind: 'override_expired', data: { capability: 'share', from: { value: 0, expires_at: at }, to: null } })).toMatchObject({ title: 'Kısıtlamanız sona erdi', team: false })
  })
})
