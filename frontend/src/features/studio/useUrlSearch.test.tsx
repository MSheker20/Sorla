import { act, fireEvent, render, screen } from '@testing-library/react'
import type { JSX } from 'react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { useUrlSearch } from './useUrlSearch'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
afterEach(() => {
  vi.useRealTimers()
})

function List(): JSX.Element {
  const { input, setInput } = useUrlSearch()
  return (
    <input
      aria-label="ara"
      value={input}
      onChange={(e) => {
        setInput(e.target.value)
      }}
    />
  )
}

function setup(): { router: ReturnType<typeof createMemoryRouter>; load: () => void } {
  let load: () => void = () => undefined
  const router = createMemoryRouter([
    { path: '/', element: <List /> },
    {
      path: '/card',
      element: <h1>Kart</h1>,
      loader: () =>
        new Promise<null>((resolve) => {
          load = () => {
            resolve(null)
          }
        }),
    },
  ])
  render(<RouterProvider router={router} />)
  fireEvent.change(screen.getByLabelText('ara'), { target: { value: 'deniz' } })
  return {
    router,
    load: () => {
      load()
    },
  }
}

it('yazma durunca aranan metin adrese yazılır', async () => {
  const { router } = setup()
  await act(() => vi.advanceTimersByTimeAsync(299))
  expect(router.state.location.search).toBe('')
  await act(() => vi.advanceTimersByTimeAsync(1))
  expect(router.state.location.search).toBe('?q=deniz')
})

it('bekleyen arama, React yeni durumu çizmeden de açılmakta olan sayfayı iptal etmez', async () => {
  const { router, load } = setup()
  await act(async () => {
    const opening = router.navigate('/card')
    // act bitmeden çizim yapılmaz: süre, sayfa açılmaya başlamış ama ekrana yansımamışken dolar.
    vi.advanceTimersByTime(300)
    load()
    await opening
  })
  expect(router.state.location.pathname).toBe('/card')
  expect(screen.getByRole('heading', { name: 'Kart' })).toBeInTheDocument()
})
