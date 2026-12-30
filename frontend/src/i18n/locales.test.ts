import { describe, expect, it } from 'vitest'

import { NAMESPACES, resources } from '@/i18n'
import { displayResources } from '@/i18n/display'
import { helpResources } from '@/i18n/help'
import { feedbackResources } from '@/i18n/feedback'
import { hostResources } from '@/i18n/host'
import { studioResources } from '@/i18n/studio'

const all = {
  tr: { ...resources.tr, studio: studioResources.tr, host: hostResources.tr, display: displayResources.tr, help: helpResources.tr, feedback: feedbackResources.tr },
  en: { ...resources.en, studio: studioResources.en, host: hostResources.en, display: displayResources.en, help: helpResources.en, feedback: feedbackResources.en },
}

function flattenKeys(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix]
  return Object.entries(value).flatMap(([key, child]) =>
    flattenKeys(child, prefix === '' ? key : `${prefix}.${key}`),
  )
}

const SNAKE_CASE_SEGMENT = /^[a-z0-9]+(_[a-z0-9]+)*$/

describe.each(NAMESPACES)('çeviri dosyası %s', (ns) => {
  const trKeys = flattenKeys(all.tr[ns]).sort()
  const enKeys = flattenKeys(all.en[ns]).sort()

  it('TR ve EN anahtar kümeleri aynıdır', () => {
    expect(trKeys).toEqual(enKeys)
  })

  it('anahtarlar snake_case ve boş olmayan metindir', () => {
    for (const key of trKeys) {
      for (const segment of key.split('.')) {
        expect(segment).toMatch(SNAKE_CASE_SEGMENT)
      }
    }
    const values = [all.tr[ns], all.en[ns]].flatMap((tree) =>
      flattenKeys(tree).map((key) =>
        key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], tree),
      ),
    )
    for (const value of values) {
      expect(typeof value).toBe('string')
      expect(value).not.toBe('')
    }
  })
})
