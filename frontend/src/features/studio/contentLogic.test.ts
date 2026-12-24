import { describe, expect, it } from 'vitest'

import { formatJoinCode } from '@/lib/joinCode'

import { NAMESPACES, resources } from '@/i18n'

import {
  formatSeconds,
  parseSeconds,
  setRangeEdge,
  parseYouTubeId,
  missingTranslations,
  moveId,
  newOption,
  questionPayload,
  questionValues,
  suggestIdentity,
  validateQuestion,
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
  })

  it('20’den sonra renk tekrar eder, şekil kayar; 400 kimlik tekrarsız (sunucu identityAt ile aynı)', () => {
    expect(suggestIdentity(20)).toEqual({ color: 'team-1', shape: 'square', fill: 'solid' })
    expect(suggestIdentity(39)).toEqual({ color: 'team-20', shape: 'circle', fill: 'solid' })
    const keys = new Set(Array.from({ length: 400 }, (_, i) => Object.values(suggestIdentity(i)).join('/')))
    expect(keys.size).toBe(400)
    expect(suggestIdentity(400)).toEqual(suggestIdentity(0))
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
    expect(validateQuestion({ ...v, text: { tr: '😀'.repeat(500) } }, ['tr'], 'tr')['text.tr']).toBeUndefined()
    expect(validateQuestion({ ...v, text: { tr: '😀'.repeat(501) } }, ['tr'], 'tr')['text.tr']).toBe('too_long')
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
      { key: 'a', text: { tr: 'x', en: 'x' }, audioAssetId: null, audioStart: '', audioEnd: '' },
      { key: 'b', text: { tr: 'y' }, audioAssetId: null, audioStart: '', audioEnd: '' },
    ]
    expect(missingTranslations(v, ['tr', 'en'], 'tr')).toEqual([{ locale: 'en', parts: ['text', 'options'] }])
    expect(missingTranslations(v, ['tr'], 'tr')).toEqual([])
  })
})

describe('soru sesi', () => {
  it('aralık ve başlatma kipi yüke girer; ses yoksa düşer', () => {
    const v = { ...questionValues(undefined), text: { tr: 'a' }, audioAssetId: 'aud', audioStart: '1:30', audioEnd: '', audioManual: true }
    expect(questionPayload(v, ['tr'])).toMatchObject({ audio_start_sec: 90, audio_end_sec: null, audio_manual: true })
    expect(questionPayload({ ...v, audioAssetId: null, audioStart: '', audioEnd: '' }, ['tr'])).toMatchObject({ audio_start_sec: null, audio_end_sec: null, audio_manual: false })
    expect(validateQuestion({ ...v, audioEnd: '20' }, ['tr'], 'tr').audio_range).toBe('video_range')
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
    expect(parseSeconds('1.30')).toBe(90)
    expect(parseSeconds('1,30')).toBe(90)
    expect(parseSeconds('1:75')).toBeNaN()
    expect(parseSeconds('1.75')).toBeNaN()
    expect(parseSeconds('1.5')).toBeNaN()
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
    'team_identity_taken',
    'question_limit',
    'correct_option_required',
    'option_count',
    'invalid_video_url',
    'video_with_image',
    'no_video',
    'no_audio',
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
      theme_id: null,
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
    const three = { ...base, options: [...base.options, { key: 'k3', text: { tr: 'C' }, audioAssetId: null, audioStart: '', audioEnd: '' }] }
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

describe('şık sesi aralığı', () => {
  const v = questionValues(undefined)
  const [a, b] = v.options
  if (a === undefined || b === undefined) throw new Error('şık yok')
  const withRange = (audioAssetId: string | null, audioStart: string, audioEnd: string) => ({
    ...v,
    text: { tr: 'S' },
    options: [{ ...a, text: { tr: 'A' }, audioAssetId, audioStart, audioEnd }, { ...b, text: { tr: 'B' } }],
  })

  it('aralığı saniyeye çevirir; ses kaldırılınca göndermez', () => {
    expect(questionPayload(withRange('snd', '1.30', '2:00'), ['tr']).options[0]).toMatchObject({ audio_start_sec: 90, audio_end_sec: 120 })
    expect(questionPayload(withRange(null, '1.30', '2:00'), ['tr']).options[0]).toMatchObject({ audio_start_sec: null, audio_end_sec: null })
  })

  it('bitişi başlangıçtan önce olan aralık kaydedilmez', () => {
    expect(validateQuestion(withRange('snd', '20', '10'), ['tr'], 'tr')).toEqual({ [`option_audio.${a.key}`]: 'video_range' })
    expect(validateQuestion(withRange('snd', '10', '20'), ['tr'], 'tr')).toEqual({})
  })
})

describe('setRangeEdge', () => {
  const r = { start: '10', end: '1:00' }
  it('ucu taşır; videonun başı ve sonu boş yazılır', () => {
    expect(setRangeEdge(r, 'start', 75 - 30, 120)).toEqual({ start: '45', end: '1:00' })
    expect(setRangeEdge(r, 'start', 0, 120)).toEqual({ start: '', end: '1:00' })
    expect(setRangeEdge(r, 'end', 130, 120)).toEqual({ start: '10', end: '' })
  })
  it('öteki ucu geçince o uç açılır', () => {
    expect(setRangeEdge(r, 'start', 90, 120)).toEqual({ start: '1:30', end: '' })
    expect(setRangeEdge(r, 'end', 5, 120)).toEqual({ start: '', end: '5' })
  })
})
