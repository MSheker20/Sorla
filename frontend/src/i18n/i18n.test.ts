import { afterEach, describe, expect, it } from 'vitest'

import { createI18n, currentLanguage, LANGUAGE_STORAGE_KEY, setLanguage } from '@/i18n'

function stubNavigatorLanguages(languages: readonly string[]): void {
  Object.defineProperty(navigator, 'languages', { configurable: true, get: () => languages })
  Object.defineProperty(navigator, 'language', { configurable: true, get: () => languages[0] })
}

afterEach(() => {
  // Örnek üzerindeki tanımları kaldır; prototipteki jsdom değerleri geri gelir.
  Reflect.deleteProperty(navigator, 'languages')
  Reflect.deleteProperty(navigator, 'language')
})

describe('arayüz dili tespiti', () => {
  it('Türkçe tarayıcıda tr açılır', () => {
    stubNavigatorLanguages(['tr-TR', 'tr'])
    const i18n = createI18n()
    expect(currentLanguage(i18n)).toBe('tr')
    expect(document.documentElement.lang).toBe('tr')
  })

  it('İngilizce tarayıcıda en açılır', () => {
    stubNavigatorLanguages(['en-GB'])
    expect(currentLanguage(createI18n())).toBe('en')
  })

  it('tr ya da en ile başlayan ilk tercih seçilir', () => {
    stubNavigatorLanguages(['de-DE', 'tr-TR', 'en-US'])
    expect(currentLanguage(createI18n())).toBe('tr')
  })

  it('desteklenmeyen dilde en açılır', () => {
    stubNavigatorLanguages(['fr-FR', 'de'])
    const i18n = createI18n()
    expect(currentLanguage(i18n)).toBe('en')
    expect(document.documentElement.lang).toBe('en')
  })

  it('kayıtlı kullanıcı seçimi tarayıcı dilinden önce gelir', () => {
    stubNavigatorLanguages(['en-US'])
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
    expect(currentLanguage(createI18n())).toBe('tr')
  })

  it('algılanan dil kullanıcı seçimi olarak saklanmaz', () => {
    stubNavigatorLanguages(['tr-TR'])
    createI18n()
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBeNull()
  })

  it('setLanguage seçimi saklar ve <html lang> günceller', async () => {
    stubNavigatorLanguages(['en-US'])
    const i18n = createI18n()
    await setLanguage(i18n, 'tr')
    expect(currentLanguage(i18n)).toBe('tr')
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('tr')
    expect(document.documentElement.lang).toBe('tr')
  })
})
