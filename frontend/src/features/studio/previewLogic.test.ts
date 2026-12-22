import { describe, expect, it } from 'vitest'

import type { Theme } from '@/api/types'

import { questionValues, type QuestionFormValues } from './contentLogic'
import { previewState, type PreviewInput } from './previewLogic'

function input(values: Partial<QuestionFormValues> = {}, extra: Partial<PreviewInput> = {}): PreviewInput {
  return {
    values: {
      ...questionValues(undefined),
      text: { tr: 'Soru', en: 'Question' },
      passage: { tr: 'Pasaj', en: 'Passage' },
      explanation: { tr: 'Açıklama', en: 'Explanation' },
      options: [
        { key: 'saved-key', id: 'saved-id', text: { tr: 'Bir', en: 'One' }, audioAssetId: 'option-audio' },
        { key: 'new-key', text: { tr: 'İki', en: 'Two' }, audioAssetId: null },
      ],
      correctKeys: ['saved-key', 'new-key'],
      correctValue: '3,5',
      audioAssetId: 'question-audio',
      ...values,
    },
    lang: 'en',
    defaultLocale: 'tr',
    ordinal: 3,
    total: 8,
    imageUrl: null,
    revealed: false,
    ...extra,
  }
}

describe('previewState', () => {
  it('builds a deterministic question_shown state from unsaved form values', () => {
    const state = previewState(input({ timeLimit: '45', imageLayout: 'below' }))

    expect(state.server_now).toBe('1970-01-01T00:00:00.000Z')
    expect(state.session).toEqual({
      status: 'question_shown',
      version: 5,
      rev: 5,
      deadline_at: null,
      remaining_ms: 45000,
      time_limit_ms: 45000,
      host_connected: true,
      content_locale: 'en',
      ordinal: 3,
      total_questions: 8,
    })
    expect(state.teams).toEqual([])
    expect(state.option_counts).toBeUndefined()
    expect(state.question).toMatchObject({
      type: 'multiple_choice',
      ordinal: 3,
      total: 8,
      text: { text: 'Question', locale: 'en' },
      passage: { text: 'Passage', locale: 'en' },
      image_layout: 'below',
      options: [
        { id: 'saved-id', label: 'A', text: { text: 'One', locale: 'en' } },
        { id: 'new-key', label: 'B', text: { text: 'Two', locale: 'en' } },
      ],
    })
  })

  it.each(['multiple_choice', 'true_false', 'numeric'] as const)('omits every answer field before revealing %s', (type) => {
    const question = previewState(input({ type })).question

    expect(question).not.toHaveProperty('correct_option_ids')
    expect(question).not.toHaveProperty('correct_option_id')
    expect(question).not.toHaveProperty('correct_value')
    expect(question).not.toHaveProperty('explanation')
  })

  it.each(['multiple_choice', 'true_false'] as const)('maps saved and unsaved correct keys when revealing %s', (type) => {
    const state = previewState(input({ type, correctKeys: ['new-key', 'saved-key', 'deleted-key'] }, { revealed: true }))

    expect(state.session?.status).toBe('revealed')
    expect(state.option_counts).toEqual({})
    expect(state.question?.type).toBe(type)
    expect(state.question?.options).toHaveLength(2)
    expect(state.question?.correct_option_ids).toEqual(['new-key', 'saved-id'])
    expect(state.question?.correct_option_id).toBe('new-key')
    expect(state.question?.explanation).toEqual({ text: 'Explanation', locale: 'en' })
    expect(state.question).not.toHaveProperty('correct_value')
  })

  it('handles an unfinished selection without inventing a correct answer', () => {
    const question = previewState(input({ correctKeys: [] }, { revealed: true })).question

    expect(question?.correct_option_ids).toEqual([])
    expect(question).not.toHaveProperty('correct_option_id')
  })

  it('falls back per text field and reports the locale actually used', () => {
    const state = previewState(input({
      text: { en: '', tr: 'Soru' },
      passage: { tr: 'Pasaj' },
      explanation: { en: '  ', tr: 'Açıklama' },
      options: [
        { key: 'a', text: { en: '', tr: 'Bir' }, audioAssetId: null },
        { key: 'b', text: { en: 'Two', tr: 'İki' }, audioAssetId: null },
      ],
    }, { revealed: true }))

    expect(state.session?.content_locale).toBe('en')
    expect(state.question?.text).toEqual({ text: 'Soru', locale: 'tr' })
    expect(state.question?.passage).toEqual({ text: 'Pasaj', locale: 'tr' })
    expect(state.question?.explanation).toEqual({ text: 'Açıklama', locale: 'tr' })
    expect(state.question?.options.map((option) => option.text)).toEqual([
      { text: 'Bir', locale: 'tr' },
      { text: 'Two', locale: 'en' },
    ])
  })

  it('keeps an empty required text but omits empty optional texts', () => {
    const question = previewState(input({ text: {}, passage: {}, explanation: {} }, { revealed: true })).question

    expect(question?.text).toEqual({ text: '', locale: 'tr' })
    expect(question).not.toHaveProperty('passage')
    expect(question).not.toHaveProperty('explanation')
  })

  it.each(['3,5', '3.5'])('reveals numeric value %s without stale options or correct ids', (correctValue) => {
    const question = previewState(input({ type: 'numeric', correctValue }, { revealed: true })).question

    expect(question?.type).toBe('numeric')
    expect(question?.options).toEqual([])
    expect(question?.correct_value).toBe(3.5)
    expect(question).not.toHaveProperty('correct_option_ids')
    expect(question).not.toHaveProperty('correct_option_id')
  })

  it.each(['', 'invalid'])('omits an unfinished numeric value (%s)', (correctValue) => {
    expect(previewState(input({ type: 'numeric', correctValue }, { revealed: true })).question)
      .not.toHaveProperty('correct_value')
  })

  it.each(['', 'invalid', '20x', 'Infinity', '0', '-1'])('defaults an invalid time limit (%s) to 20 seconds', (timeLimit) => {
    expect(previewState(input({ timeLimit })).session).toMatchObject({ remaining_ms: 20000, time_limit_ms: 20000 })
  })

  it('builds a stopped YouTube clip using seconds and minute timestamps', () => {
    const question = previewState(input({
      videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
      videoStart: '90',
      videoEnd: '2:30',
      videoAutoplay: true,
    })).question

    expect(question?.video).toEqual({ id: 'dQw4w9WgXcQ', start_sec: 90, end_sec: 150, playing: false })
    expect(question?.image_url).toBeUndefined()
  })

  it.each(['', 'bad'])('omits empty or invalid clip bounds (%s)', (bound) => {
    expect(previewState(input({ videoUrl: 'dQw4w9WgXcQ', videoStart: bound, videoEnd: bound })).question?.video)
      .toEqual({ id: 'dQw4w9WgXcQ', playing: false })
  })

  it('gives the resolved image priority over video', () => {
    const question = previewState(input({ videoUrl: 'dQw4w9WgXcQ' }, { imageUrl: '/unsaved-image.png' })).question

    expect(question?.image_url).toBe('/unsaved-image.png')
    expect(question).not.toHaveProperty('video')
  })

  it('omits invalid video URLs', () => {
    expect(previewState(input({ videoUrl: 'https://example.com/video' })).question).not.toHaveProperty('video')
  })

  it.each([false, true])('never includes question or option audio (revealed: %s)', (revealed) => {
    const question = previewState(input({}, { revealed })).question

    expect(question).not.toHaveProperty('audio_url')
    for (const option of question?.options ?? []) expect(option).not.toHaveProperty('audio_url')
  })

  it('includes the supplied theme only when present', () => {
    const theme: Theme = { colors: null, font_family: 'system', style: 'stamp', assets: {} }

    expect(previewState(input({}, { theme })).theme).toBe(theme)
    expect(previewState(input())).not.toHaveProperty('theme')
  })
})
