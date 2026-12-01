import { QueryClient } from '@tanstack/react-query'

/** Sunucu durumunun tek sahibi (CODING_RULES 7.3). Sorgu anahtarı fabrikaları özellik eklendikçe gelir. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  })
}
