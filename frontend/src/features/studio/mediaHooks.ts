import { useInfiniteQuery, type UseInfiniteQueryResult, type InfiniteData } from '@tanstack/react-query'

import { isApiError } from '@/api/client'
import type { MediaAsset, MediaKind, MediaPage } from '@/api/types'

import { errorText, studioText } from './errorText'
import { listMedia, studioKeys } from './studioApi'

/** Kütüphane sayfalarını imleçle yükler; aynı tür için paylaşılan önbellek anahtarı kullanır. */
export function useMediaPages(kind: MediaKind | '', enabled = true): UseInfiniteQueryResult<InfiniteData<MediaPage, string | null>> {
  return useInfiniteQuery({
    queryKey: studioKeys.mediaList(kind),
    queryFn: ({ pageParam }) => listMedia({ kind, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    retry: false,
    enabled,
  })
}

export function assetName(a: MediaAsset): string {
  return a.label !== null && a.label !== '' ? a.label : a.original_name
}

/** Hata kodunu (ve varsa kullanım sayısını) çevrilmiş metne çevirir. */
export function mediaErrorText(i18n: Parameters<typeof errorText>[0], err: unknown): string {
  if (isApiError(err) && (err.code === 'media_in_use' || err.code === 'theme_in_use')) {
    const count = err.details?.usage_count
    return studioText(i18n, `media.${err.code}`, { count: typeof count === 'number' ? count : 0 })
  }
  return errorText(i18n, isApiError(err) ? err.code : 'unknown')
}

