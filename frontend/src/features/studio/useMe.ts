import { useQuery, type UseQueryResult } from '@tanstack/react-query'

import type { AdminUser } from '@/api/types'

import { getMe, studioKeys } from './studioApi'

/** Oturumdaki hesap; kabuk ve sayfalar aynı kaydı paylaşır. */
export function useMe(): UseQueryResult<AdminUser> {
  return useQuery({ queryKey: studioKeys.me(), queryFn: ({ signal }) => getMe(signal), retry: false, staleTime: 5 * 60_000 })
}
