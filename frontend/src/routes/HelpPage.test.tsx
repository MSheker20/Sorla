import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createI18n, LANGUAGE_STORAGE_KEY, loadNamespaces, resources } from '@/i18n'
import { helpResources } from '@/i18n/help'
import { hostResources } from '@/i18n/host'
import { studioResources } from '@/i18n/studio'
import { HELP_GROUPS } from '@/lib/helpTopics'

import { routes } from './routes'

const IDS = HELP_GROUPS.flatMap(([, topics]) => topics)

async function renderHelp(lang: 'tr' | 'en') {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, lang)
  await loadNamespaces(['help'])
  render(
    <I18nextProvider i18n={createI18n()}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/help'] })} />
    </I18nextProvider>,
  )
  await screen.findByRole('heading', { level: 1 })
}

function texts(value: unknown): string[] {
  return typeof value === 'string' ? [value] : Object.values(value as object).flatMap(texts)
}

afterEach(() => {
  window.location.hash = ''
})

describe('/help', () => {
  it('girişsiz açılır; içindekiler her konuya sırayla bağlanır', async () => {
    await renderHelp('tr')
    expect(screen.getByRole('heading', { level: 1, name: 'Sorla nasıl kullanılır?' })).toBeInTheDocument()

    const links = within(screen.getByRole('navigation', { name: 'Konular' })).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual(IDS.map((id) => `#${id}`))
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(links.map((a) => a.textContent))
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(HELP_GROUPS.length)
    for (const [i, id] of IDS.entries()) {
      expect(document.getElementById(id)).toBe(screen.getByRole('region', { name: links[i]?.textContent ?? '' }))
    }
  })

  it('dil düğmesi metni İngilizceye çevirir', async () => {
    await renderHelp('tr')
    await userEvent.setup().click(screen.getByRole('button', { name: 'English' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'How to use Sorla' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 3, name: 'Preparing a quiz' })).toBeInTheDocument()
    expect(screen.getByLabelText('Video: Preparing a quiz')).toHaveAttribute('src', '/yardim/en/quiz.mp4')
  })

  it('adresteki başlığa kayar', async () => {
    const scroll = vi.fn<(this: Element) => void>()
    Element.prototype.scrollIntoView = scroll
    window.location.hash = '#host'
    await renderHelp('en')
    expect(scroll.mock.contexts).toEqual([document.getElementById('host')])
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  })
})

it.each(['tr', 'en'])('%s: her konunun videosu ve kapağı vardır', (lang) => {
  const files = Object.keys(import.meta.glob('/public/yardim/*/*')).filter((path) => path.includes(`/${lang}/`))
  expect(files.sort()).toEqual(IDS.flatMap((id) => ['mp4', 'webp'].map((ext) => `/public/yardim/${lang}/${id}.${ext}`)).sort())
})

// Bir düğmenin adı değişirse yardım metni eskimesin.
it.each(['tr', 'en'] as const)('%s: tırnak içindeki her ad arayüzde vardır', (lang) => {
  const labels = new Set(texts([studioResources[lang], hostResources[lang], resources[lang].play]))
  const named = texts(helpResources[lang]).flatMap((s) => [...s.matchAll(/“([^”]+)”/g)].map((m) => m[1]))
  expect(named.length).toBeGreaterThan(50)
  expect(named.filter((name) => name === undefined || !labels.has(name))).toEqual([])
})
