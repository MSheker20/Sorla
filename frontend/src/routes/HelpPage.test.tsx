import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createI18n, LANGUAGE_STORAGE_KEY, loadNamespaces, resources } from '@/i18n'
import { helpResources } from '@/i18n/help'
import { hostResources } from '@/i18n/host'
import { studioResources } from '@/i18n/studio'
import { HELP_GROUPS, HELP_TOPICS } from '@/lib/helpTopics'

import { routes } from './routes'


async function renderHelp(lang: 'tr' | 'en', path = '/help') {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, lang)
  await loadNamespaces(['help'])
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <I18nextProvider i18n={createI18n()}>
      <RouterProvider router={router} />
    </I18nextProvider>,
  )
  await screen.findByRole('heading', { level: 1 })
  return router
}

function texts(value: unknown): string[] {
  return typeof value === 'string' ? [value] : Object.values(value as object).flatMap(texts)
}

const scrollTo = vi.fn<typeof window.scrollTo>()

beforeEach(() => {
  scrollTo.mockClear()
  vi.stubGlobal('scrollTo', scrollTo)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('/help', () => {
  it('girişsiz açılır; kartlar her konuya sırayla bağlanır', async () => {
    await renderHelp('tr')
    expect(screen.getByRole('heading', { level: 1, name: 'Sorla nasıl kullanılır?' })).toBeInTheDocument()

    const links = within(screen.getByRole('navigation', { name: 'Konular' })).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual(HELP_TOPICS.map((id) => `/help#${id}`))
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(HELP_GROUPS.length)
    expect(screen.getByRole('link', { name: 'Quiz hazırlama' })).toBeInTheDocument()
  })

  it.each(HELP_TOPICS)('paylaşılan #%s bağlantısı doğrudan o konuyu açar', async (id) => {
    await renderHelp('tr', `/help#${id}`)
    const { title, steps, notes } = helpResources.tr.sections[id]
    const article = screen.getByRole('article', { name: title })
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
    expect(within(article).getByLabelText(`Video: ${title}`)).toHaveAttribute('src', `/yardim/tr/${id}.mp4`)
    for (const text of [...steps, ...notes]) expect(article).toHaveTextContent(text)
  })

  it('bilinmeyen # konu listesini gösterir', async () => {
    await renderHelp('tr', '/help#yok')
    expect(screen.getByRole('heading', { level: 1, name: 'Sorla nasıl kullanılır?' })).toBeInTheDocument()
  })

  it('konudan konuya geçince sayfa başa döner, odak içeriğe geçer; listeye dönülebilir', async () => {
    const user = userEvent.setup()
    const router = await renderHelp('en')
    await user.click(screen.getByRole('link', { name: 'Running the game' }))
    const article = await screen.findByRole('article', { name: 'Running the game' })
    expect(router.state.location.hash).toBe('#host')
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0)
    expect(document.activeElement).toContainElement(article)

    await user.click(within(screen.getByRole('navigation', { name: 'Previous and next topic' })).getByRole('link', { name: /^Next topic/ }))
    expect(await screen.findByRole('article', { name: helpResources.en.sections.fix.title })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'All topics' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'How to use Sorla' })).toBeInTheDocument()
  })

  it('dil düğmesi açık konuyu İngilizceye çevirir', async () => {
    await renderHelp('tr', '/help#quiz')
    await userEvent.setup().click(screen.getByRole('button', { name: 'English' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Preparing a quiz' })).toBeInTheDocument()
    expect(screen.getByLabelText('Video: Preparing a quiz')).toHaveAttribute('src', '/yardim/en/quiz.mp4')
  })
})

it.each(['tr', 'en'])('%s: her konunun videosu ve kapağı vardır', (lang) => {
  const files = Object.keys(import.meta.glob('/public/yardim/*/*')).filter((path) => path.includes(`/${lang}/`))
  expect(files.sort()).toEqual(HELP_TOPICS.flatMap((id) => ['mp4', 'webp'].map((ext) => `/public/yardim/${lang}/${id}.${ext}`)).sort())
})

// Bir düğmenin adı değişirse yardım metni eskimesin.
it.each(['tr', 'en'] as const)('%s: tırnak içindeki her ad arayüzde vardır', (lang) => {
  const labels = new Set(texts([studioResources[lang], hostResources[lang], resources[lang].play]))
  const named = texts(helpResources[lang]).flatMap((s) => [...s.matchAll(/“([^”]+)”/g)].map((m) => m[1]))
  expect(named.length).toBeGreaterThan(50)
  expect(named.filter((name) => name === undefined || !labels.has(name))).toEqual([])
})
