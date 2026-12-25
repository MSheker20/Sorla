import type { CeremonyView, FinalView } from '@/api/types'

const STEPS: readonly (FinalView | undefined)[] = ['curtain', 'race', 'third', 'second', 'first'] satisfies CeremonyView[]

/** Büyük final töreni sürüyor mu (perdeden birincinin açılışına dek; PC §5.1). */
export function isCeremonyView(view: FinalView | undefined): view is CeremonyView {
  return STEPS.includes(view)
}
