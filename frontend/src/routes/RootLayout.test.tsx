import { act, render } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { expect, it, vi } from 'vitest'

import { RootLayout } from './RootLayout'

it('yeni sayfada başa kaydırır; aynı sayfada sekme değişince ve geri gidişte kaydırmaz', async () => {
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
  const children = [
    { path: 'a', element: <p>a</p> },
    { path: 'b', element: <p>b</p> },
  ]
  const router = createMemoryRouter([{ path: '/', Component: RootLayout, children }], { initialEntries: ['/a'] })
  render(<RouterProvider router={router} />)
  await act(() => router.navigate('/a?tab=2', { replace: true }))
  expect(scrollTo).not.toHaveBeenCalled()
  await act(() => router.navigate('/b'))
  expect(scrollTo).toHaveBeenCalledTimes(1)
  await act(() => router.navigate(-1))
  expect(scrollTo).toHaveBeenCalledTimes(1)
})
