import { describe, expect, it } from 'vitest'

import { NAMESPACES, resources } from '@/i18n'

import {
  formatJoinCode,
  formatSeconds,
  parseSeconds,
  parseYouTubeId,
  missingTranslations,
  moveId,
  newOption,
  questionPayload,
  questionValues,
  newPlanRow,
  planPayload,
  type PlanRow,
  suggestIdentity,
  validateQuestion,
  validatePlan,
  slideMove,
  withType,
  slidePayload,
  slideValues,
  validateSlide,
} from './contentLogic'

describe('moveId', () => {
  it('komşu ile yer değiştirir; sınırda null döner', () => {
    expect(moveId(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c'])
    expect(moveId(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b'])
    expect(moveId(['a', 'b'], 'a', -1)).toBeNull()
    expect(moveId(['a', 'b'], 'b', 1)).toBeNull()
    expect(moveId(['a'], 'x', 1)).toBeNull()
  })
})

describe('suggestIdentity (PC §3.6)', () => {
  it('ilk 10 grup dolu, sonraki 10 halka; şekil 10’da başa sarar', () => {
    expect(suggestIdentity(0)).toEqual({ color: 'team-1', shape: 'circle', fill: 'solid' })
    expect(suggestIdentity(9)).toEqual({ color: 'team-10', shape: 'half_disc', fill: 'solid' })
    expect(suggestIdentity(10)).toEqual({ color: 'team-11', shape: 'circle', fill: 'ring' })
    expect(suggestIdentity(20)).toEqual({ color: 'team-1', shape: 'circle', fill: 'solid' })
  })
})

describe('etap planı (PC §3.5)', () => {
  const row = (over: Partial<PlanRow> = {}): PlanRow => ({ ...newPlanRow(5), title: { tr: 'Etap' }, ...over })

  it('başlık, soru sayısı ve dilim toplamı denetlenir', () => {
    const a = row()
    const b = row()
    expect(validatePlan([a, b], ['tr'], 'tr', 10)).toEqual({})
    expect(validatePlan([a, b], ['tr'], 'tr', 9)).toEqual({ [b.key]: 'sum_exceeds' })
    expect(validatePlan([row({ title: {} })], ['tr'], 'tr', 10)).toMatchObject({})
    expect(Object.values(validatePlan([row({ title: {} })], ['tr'], 'tr', 10))).toEqual(['title_required'])
    expect(Object.values(validatePlan([row({ questionCount: '0' })], ['tr'], 'tr', 10))).toEqual(['count_invalid'])
  })

  it('ilerleme son etapta yasak; geçerli planda yük taşınır', () => {
    const a = row({ advanceCount: '2', carry: true })
    const b = row({ advanceCount: '1' })
    expect(validatePlan([a, b], ['tr'], 'tr', 10)).toEqual({ [b.key]: 'advance_last' })
    expect(planPayload([a, row()], ['tr'])).toEqual([
      { title: { tr: 'Etap' }, question_count: 5, advance_count: 2, carry_points: true },
      { title: { tr: 'Etap' }, question_count: 5, advance_count: null, carry_points: false },
    ])
  })
})

describe('soru doğrulama ve yük', () => {
  it('varsayılan dil zorunlu; şık sayısı ve doğru şık denetlenir', () => {
    const v = questionValues(undefined)
    expect(Object.keys(validateQuestion(v, ['tr', 'en'], 'tr')).sort()).toEqual([`option.${v.options[0]?.key ?? ''}.tr`, `option.${v.options[1]?.key ?? ''}.tr`, 'text.tr'].sort())
    const one = { ...v, options: v.options.slice(0, 1) }
    expect(validateQuestion(one, ['tr'], 'tr').options).toBe('option_count')
    const noCorrect = { ...v, correctKeys: ['yok'] }
    expect(validateQuestion(noCorrect, ['tr'], 'tr').correct).toBe('correct_required')
    const seven = { ...v, options: [...v.options, newOption(), newOption(), newOption(), newOption(), newOption()] }
    expect(validateQuestion(seven, ['tr'], 'tr').options).toBe('option_count')
  })

  it('rune sayar: 280 emoji kabul, 281 reddedilir', () => {
    const v = questionValues(undefined)
    v.options.forEach((o) => {
      o.text = { tr: 'x' }
    })
    expect(validateQuestion({ ...v, text: { tr: '😀'.repeat(280) } }, ['tr'], 'tr')['text.tr']).toBeUndefined()
    expect(validateQuestion({ ...v, text: { tr: '😀'.repeat(281) } }, ['tr'], 'tr')['text.tr']).toBe('too_long')
  })

  it('içerik dilleri dışındaki metin yüke girmez', () => {
    const v = questionValues(undefined)
    v.text = { tr: 'a', en: 'b' }
    expect(questionPayload(v, ['tr']).text).toEqual({ tr: 'a' })
  })

  it('eksik çeviri: yalnız varsayılan dilde dolu olup diğerinde boş parçalar', () => {
    const v = questionValues(undefined)
    v.text = { tr: 'a' }
    v.options = [
      { key: 'a', text: { tr: 'x', en: 'x' }, audioAssetId: null },
      { key: 'b', text: { tr: 'y' }, audioAssetId: null },
    ]
    expect(missingTranslations(v, ['tr', 'en'], 'tr')).toEqual([{ locale: 'en', parts: ['text', 'options'] }])
    expect(missingTranslations(v, ['tr'], 'tr')).toEqual([])
  })
})

describe('YouTube videosu', () => {
  const ID = 'dQw4w9WgXcQ'
  it('adres biçimlerinden kimlik çıkarır, başka alan adını reddeder', () => {
    for (const u of [ID, `https://www.youtube.com/watch?v=${ID}&t=4s`, `youtu.be/${ID}`, `https://youtube.com/shorts/${ID}`, `https://m.youtube.com/watch?v=${ID}`]) {
      expect(parseYouTubeId(u)).toBe(ID)
    }
    for (const u of ['', 'abc', `https://evil.com/watch?v=${ID}`, `https://youtube.com.evil.com/watch?v=${ID}`, 'javascript:alert(1)']) {
      expect(parseYouTubeId(u)).toBeNull()
    }
  })

  it('saniye ve dk:sn', () => {
    expect(parseSeconds('')).toBeNull()
    expect(parseSeconds('90')).toBe(90)
    expect(parseSeconds('1:30')).toBe(90)
    expect(parseSeconds('1:75')).toBeNaN()
    expect(parseSeconds('abc')).toBeNaN()
    expect(formatSeconds(90)).toBe('1:30')
    expect(formatSeconds(5)).toBe('5')
    expect(formatSeconds(null)).toBe('')
  })

  it('doğrulama ve yük: kimlik gönderilir, aralık denetlenir, boş adres videoyu kaldırır', () => {
    const v = { ...questionValues(undefined), videoUrl: `https://youtu.be/${ID}`, videoStart: '0:10', videoEnd: '40', videoAutoplay: true }
    const p = questionPayload(v, ['tr'])
    expect(p).toMatchObject({ video_url: ID, video_start_sec: 10, video_end_sec: 40, video_autoplay: true })
    expect(validateQuestion({ ...v, videoUrl: 'nope' }, ['tr'], 'tr').video).toBe('invalid_video_url')
    expect(validateQuestion({ ...v, videoEnd: '5' }, ['tr'], 'tr').video_range).toBe('video_range')
    expect(validateQuestion(v, ['tr'], 'tr').video_range).toBeUndefined()
    expect(questionPayload({ ...v, videoUrl: ' ' }, ['tr'])).toMatchObject({ video_url: '', video_autoplay: false, video_start_sec: null })
  })
})

describe('katılım kodu biçimi', () => {
  it('8 karakteri 4-4 gösterir', () => {
    expect(formatJoinCode('abcd2345')).toBe('ABCD-2345')
    expect(formatJoinCode('ABC')).toBe('ABC')
  })
})

describe('hata kodu çevirileri (PC §8.4–8.5)', () => {
  const CODES = [
    'game_open',
    'game_finished',
    'quiz_not_ready',
    'stages_not_allowed',
    'stage_limit',
    'advance_without_next_stage',
    'order_mismatch',
    'session_open',
    'confirmation_mismatch',
    'team_limit',
    'team_color_taken',
    'team_shape_taken',
    'question_limit',
    'correct_option_required',
    'option_count',
    'invalid_video_url',
    'video_with_image',
    'no_video',
    'missing_default_locale',
    'asset_kind_mismatch',
    'unsupported_locale',
    'validation_failed',
    'not_found',
    'forbidden',
    'unauthorized',
  ]
  it.each(['tr', 'en'] as const)('%s: her kodun çevirisi vardır', (lng) => {
    const errors = resources[lng].errors as Record<string, string>
    for (const code of CODES) expect(errors[code], `${lng}:${code}`).toBeTruthy()
  })
  it('errors ad alanı kayıtlıdır', () => {
    expect(NAMESPACES).toContain('errors')
  })
})

describe('ara slayt', () => {
  const locales = ['tr', 'en'] as const
  it('başlık, görsel ya da videodan biri gerekir', () => {
    expect(validateSlide(slideValues(undefined), locales, 'tr')).toEqual({ slide: 'slide_empty' })
    expect(validateSlide({ ...slideValues(undefined), title: { en: 'Break' } }, locales, 'tr')).toEqual({})
    expect(validateSlide({ ...slideValues(undefined), imageAssetId: 'img' }, locales, 'tr')).toEqual({})
    expect(validateSlide({ ...slideValues(undefined), videoUrl: 'https://vimeo.com/1' }, locales, 'tr')).toEqual({ video: 'invalid_video_url' })
    expect(validateSlide({ ...slideValues(undefined), title: { tr: 'x'.repeat(121) } }, locales, 'tr')).toEqual({ 'title.tr': 'too_long' })
  })
  it('yük video kimliğini ve bağlandığı soruyu taşır', () => {
    const v = { ...slideValues(undefined), title: { tr: ' Ara ' }, videoUrl: 'https://youtu.be/dQw4w9WgXcQ', videoStart: '1:30' }
    expect(slidePayload(v, locales, 'q1')).toEqual({
      after_question_id: 'q1',
      title: { tr: 'Ara' },
      image_asset_id: null,
      video_url: 'dQw4w9WgXcQ',
      video_start_sec: 90,
      video_end_sec: null,
      video_autoplay: false,
    })
  })
})

describe('slideMove', () => {
  const qs = ['q1', 'q2']
  const slides = [
    { id: 'h', after_question_id: null, position: 0 },
    { id: 'a', after_question_id: 'q1', position: 0 },
    { id: 'b', after_question_id: 'q1', position: 1 },
  ]
  it('grup içinde yer değiştirir, sınırda soruyu aşar', () => {
    expect(slideMove(qs, slides, 'b', -1)).toEqual({ after: 'q1', position: 0 })
    expect(slideMove(qs, slides, 'a', -1)).toEqual({ after: null, position: 1 })
    expect(slideMove(qs, slides, 'h', 1)).toEqual({ after: 'q1', position: 0 })
    expect(slideMove(qs, slides, 'b', 1)).toEqual({ after: 'q2', position: 0 })
    expect(slideMove(qs, slides, 'h', -1)).toBeNull()
    expect(slideMove(qs, [{ id: 'z', after_question_id: 'q2', position: 0 }], 'z', 1)).toBeNull()
  })
})

describe('doğru/yanlış tipi', () => {
  it('geçişte iki sabit şık kalır, kimlikler korunur, tek doğru seçilir', () => {
    const base = questionValues(undefined)
    const three = { ...base, options: [...base.options, { key: 'k3', text: { tr: 'C' }, audioAssetId: null }] }
    const tf = withType(three, 'true_false')
    expect(tf.options.map((o) => o.text)).toEqual([{ tr: 'Doğru', en: 'True' }, { tr: 'Yanlış', en: 'False' }])
    expect(tf.options[0]?.key).toBe(base.options[0]?.key)
    expect(tf.correctKeys).toHaveLength(1)
    expect(validateQuestion({ ...tf, text: { tr: 'Soru' } }, ['tr'], 'tr')).toEqual({})
    expect(questionPayload({ ...tf, text: { tr: 'Soru' } }, ['tr']).type).toBe('true_false')
  })
})

describe('değer tahmini tipi', () => {
  it('doğru değer zorunlu, şıklar gönderilmez, virgül kabul edilir', () => {
    const v = withType({ ...questionValues(undefined), text: { tr: 'Kaç?' } }, 'numeric')
    expect(validateQuestion(v, ['tr'], 'tr').correct).toBe('value_required')
    const ok = { ...v, correctValue: '3,5' }
    expect(validateQuestion(ok, ['tr'], 'tr')).toEqual({})
    const body = questionPayload(ok, ['tr'])
    expect(body.correct_value).toBe(3.5)
    expect(body.options).toEqual([])
  })
})
