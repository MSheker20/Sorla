import { describe, expect, it } from 'vitest'

import { NAMESPACES, resources } from '@/i18n'

import {
  formatJoinCode,
  missingTranslations,
  moveId,
  newOption,
  questionPayload,
  questionValues,
  stagePayload,
  stageValues,
  suggestIdentity,
  validateQuestion,
  validateStage,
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

describe('etap doğrulama ve yük', () => {
  it('ilerleme sayısı 1–20 tam sayı olmalı; kapalıyken denetlenmez', () => {
    const v = stageValues(undefined, 'fixed')
    v.title = { tr: 'Etap' }
    expect(validateStage(v, ['tr'], 'tr')).toEqual({})
    expect(validateStage({ ...v, advance: true, advanceCount: '0' }, ['tr'], 'tr')).toEqual({ advance: 'out_of_range' })
    expect(validateStage({ ...v, advance: true, advanceCount: '21' }, ['tr'], 'tr')).toEqual({ advance: 'out_of_range' })
    expect(validateStage({ ...v, advance: true, advanceCount: '2.5' }, ['tr'], 'tr')).toEqual({ advance: 'not_integer' })
    expect(validateStage({ ...v, advance: false, advanceCount: 'x' }, ['tr'], 'tr')).toEqual({})
  })

  it('carry_points ilerleme kapalıyken false; patch miras için null gönderir', () => {
    const v = { ...stageValues(undefined, 'fixed'), title: { tr: ' Etap ', en: '' }, carry: true }
    expect(stagePayload(v, ['tr', 'en'], 'create')).toEqual({ title: { tr: 'Etap' }, scoring_rule: 'fixed', advance_count: null, carry_points: false })
    expect(stagePayload(v, ['tr'], 'patch').answer_mode).toBeNull()
  })
})

describe('soru doğrulama ve yük', () => {
  it('varsayılan dil zorunlu; şık sayısı ve doğru şık denetlenir', () => {
    const v = questionValues(undefined)
    expect(Object.keys(validateQuestion(v, ['tr', 'en'], 'tr')).sort()).toEqual([`option.${v.options[0]?.key ?? ''}.tr`, `option.${v.options[1]?.key ?? ''}.tr`, 'text.tr'].sort())
    const one = { ...v, options: v.options.slice(0, 1) }
    expect(validateQuestion(one, ['tr'], 'tr').options).toBe('option_count')
    const noCorrect = { ...v, correctKey: 'yok' }
    expect(validateQuestion(noCorrect, ['tr'], 'tr').correct).toBe('one_correct')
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

describe('katılım kodu biçimi', () => {
  it('8 karakteri 4-4 gösterir', () => {
    expect(formatJoinCode('abcd2345')).toBe('ABCD-2345')
    expect(formatJoinCode('ABC')).toBe('ABC')
  })
})

describe('hata kodu çevirileri (PC §8.4–8.5)', () => {
  const CODES = [
    'stage_limit',
    'stage_not_pending',
    'stage_has_sessions',
    'order_mismatch',
    'competition_live',
    'team_limit',
    'team_color_taken',
    'team_shape_taken',
    'team_has_history',
    'stage_not_editable',
    'stage_team_limit',
    'stage_finalized',
    'question_limit',
    'question_already_played',
    'exactly_one_correct_required',
    'option_count',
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
