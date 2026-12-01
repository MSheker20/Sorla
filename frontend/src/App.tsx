import { QueryClientProvider } from '@tanstack/react-query'
import type { JSX } from 'react'
import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'

import { createQueryClient } from '@/api/queryClient'
import { routes } from '@/routes/routes'

const queryClient = createQueryClient()
const router = createBrowserRouter(routes)

export function App(): JSX.Element {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}
