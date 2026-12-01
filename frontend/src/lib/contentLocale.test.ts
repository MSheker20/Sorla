import { describe, expect, it } from 'vitest'

import { hostContentLocales, isTranslationMissing, playContentLang, resolveLocalized } from './contentLocale'

describe('resolveLocalized (PC §3.1 okuma çözümlemesi)', () => {
  it('istenen dil doluysa onu döner', () => {
    expect(resolveLocalized({ tr: 'Merhaba', en: 'Hello' }, 'en', 'tr')).toEqual({ text: 'Hello', locale: 'en' })
  })

  it('istenen dil eksikse varsayılan dile düşer', () => {
    expect(resolveLocalized({ tr: 'Merhaba' }, 'en', 'tr')).toEqual({ text: 'Merhaba', locale: 'tr' })
  })

  it('boşluktan ibaret değer eksik sayılır', () => {
    expect(resolveLocalized({ tr: 'Merhaba', en: '  ' }, 'en', 'tr')).toEqual({ text: 'Merhaba', locale: 'tr' })
  })

  it('istenen ve varsayılan boşsa sabit sırada (tr, en) ilk dolu dile düşer', () => {
    expect(resolveLocalized({ en: 'Hello' }, 'tr', 'tr')).toEqual({ text: 'Hello', locale: 'en' })
    expect(resolveLocalized({ tr: 'Merhaba', en: 'Hello' }, 'de', 'de')).toEqual({ text: 'Merhaba', locale: 'tr' })
  })

  it('hiç metin yoksa boş metin ve boş dil', () => {
    expect(resolveLocalized({}, 'tr', 'tr')).toEqual({ text: '', locale: '' })
    expect(resolveLocalized(null, 'tr', 'tr')).toEqual({ text: '', locale: '' })
  })
})

describe('playContentLang (PC §10.3)', () => {
  it('arayüz dili içerik dilleri içindeyse onu seçer', () => {
    expect(playContentLang('en', ['tr', 'en'], 'tr')).toBe('en')
  })

  it('arayüz dili içerik dilleri dışındaysa oturum dili', () => {
    expect(playContentLang('en', ['tr'], 'tr')).toBe('tr')
  })

  it('oturum yokken ilk içerik diline döner', () => {
    expect(playContentLang('en', ['tr'], undefined)).toBe('tr')
    expect(playContentLang('en', [], undefined)).toBe('en')
  })
})

describe('isTranslationMissing', () => {
  it('çözülen dil istenenden farklıysa true', () => {
    expect(isTranslationMissing({ text: 'Merhaba', locale: 'tr' }, 'en')).toBe(true)
    expect(isTranslationMissing({ text: 'Hello', locale: 'en' }, 'en')).toBe(false)
  })

  it('metin yoksa ya da boşsa rozet gerekmez', () => {
    expect(isTranslationMissing(undefined, 'en')).toBe(false)
    expect(isTranslationMissing({ text: '', locale: '' }, 'en')).toBe(false)
  })
})

describe('hostContentLocales', () => {
  it('oturumun content_locales listesini esas alır', () => {
    expect(hostContentLocales({ content_locales: ['tr', 'en'] }, ['tr'])).toEqual(['tr', 'en'])
  })

  it('liste yoksa ya da boşsa çıkarıma döner', () => {
    expect(hostContentLocales({}, ['en', 'tr'])).toEqual(['en', 'tr'])
    expect(hostContentLocales({ content_locales: [] }, ['tr'])).toEqual(['tr'])
  })
})
