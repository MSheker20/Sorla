import { useEffect, useState } from 'react'

import type { DisplayState } from '@/api/types'

import { canAnimate } from './useFlip'
import { useReducedMotion } from '@/hooks/useReducedMotion'

/** Numara kartı ekranı tamamen örttüğü an: alttaki içerik bu andan sonra yeni soruya geçer (display.css d-intro-*). */
const COVER_MS = 700
/** Tören süresi: şerit → kart → bekleme → şerit (DESIGN §6, P-M2 prototipi). */
const INTRO_MS = 2700
/** Yeni soru çizildikten sonra ikinci şeridin onu tamamen açmasına kalan süre; şıklar bundan sonra dağıtılır. */
export const INTRO_ENTER_DELAY_MS = INTRO_MS - COVER_MS
/** Çıkış şeridinin soruyu açma süresi (2000–2700 ms); soru bloğu bu sürenin başında belirir. */
export const INTRO_SWEEP_MS = 700

interface Intro {
  sq: string
  /** Kart ekranı örtene dek çizilmeye devam eden önceki durum (çoğu zaman puan tablosu). */
  held: DisplayState
  covered: boolean
}

export interface QuestionIntroState {
  /** Sahnede çizilecek durum: tören kartı örtene dek önceki durum, sonra güncel durum. */
  shown: DisplayState
  intro: Intro | null
}

/**
 * Yeni soru `question_shown` ile gelince soru geçişi töreni başlar. İlk çizimde (yeniden bağlanma, sayfa
 * yenileme) ve azaltılmış harekette oynamaz; soru yine anında çizilir. Süre sunucuda işlemez: `question_shown`'da
 * süre henüz başlamamıştır, tören host'un akışını bekletmez.
 */
export function useQuestionIntro(state: DisplayState): QuestionIntroState {
  const reduced = useReducedMotion()
  const sq = state.question?.sq_id ?? null
  const status = state.session?.status
  const [track, setTrack] = useState({ sq, prev: state })
  const [intro, setIntro] = useState<Intro | null>(null)
  if (track.sq !== sq || track.prev !== state) {
    if (track.sq !== sq && sq !== null && status === 'question_shown' && !reduced && canAnimate()) {
      setIntro({ sq, held: intro !== null && !intro.covered ? intro.held : track.prev, covered: false })
    }
    setTrack({ sq, prev: state })
  }
  // Süre başladı (ya da soru geçildi): tören geri sayımı ve canlı ekranı örtmez.
  if (intro !== null && status !== 'question_shown') setIntro(null)

  const introSq = intro?.sq ?? null
  const imageUrl = introSq === null ? undefined : state.question?.image_url
  // Görsel perde arkasında çözülür; soru açılırken boş kutu görünmez. Yalnız gösterilen sorunun görselidir.
  useEffect(() => {
    if (imageUrl === undefined || imageUrl === '') return
    const img = new Image()
    img.src = imageUrl
    void img.decode().catch(() => undefined) // yüklenemezse hatayı sahnedeki <img> gösterir
  }, [imageUrl])
  useEffect(() => {
    if (introSq === null) return
    const cover = setTimeout(() => {
      setIntro((i) => (i?.sq === introSq ? { ...i, covered: true } : i))
    }, COVER_MS)
    const done = setTimeout(() => {
      setIntro((i) => (i?.sq === introSq ? null : i))
    }, INTRO_MS)
    return () => {
      clearTimeout(cover)
      clearTimeout(done)
    }
  }, [introSq])

  return { shown: intro !== null && !intro.covered ? intro.held : state, intro }
}
