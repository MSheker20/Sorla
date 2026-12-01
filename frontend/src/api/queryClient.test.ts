import { describe, expect, it } from 'vitest'

import { createQueryClient } from './queryClient'

describe('createQueryClient', () => {
  it('sorguları bir kez yeniden dener, pencere odağında yeniden çekmez', () => {
    const opts = createQueryClient().getDefaultOptions().queries
    expect(opts?.retry).toBe(1)
    expect(opts?.refetchOnWindowFocus).toBe(false)
  })

  it('her çağrıda bağımsız önbellek verir', () => {
    const a = createQueryClient()
    const b = createQueryClient()
    a.setQueryData(['k'], 1)
    expect(b.getQueryData(['k'])).toBeUndefined()
  })
})
