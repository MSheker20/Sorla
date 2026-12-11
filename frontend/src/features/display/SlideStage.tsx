import type { JSX } from 'react'

import type { DisplaySlide } from '@/api/types'

import { QuestionVideo } from './QuestionVideo'

/** Sorular arasındaki ara slayt: isteğe bağlı başlık ve görsel ya da video, ekranın ortasında büyük. */
export function SlideStage({ slide }: { slide: DisplaySlide }): JSX.Element {
  const media = slide.image_url !== undefined || slide.video !== undefined
  return (
    <section data-testid="slide-stage" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-6">
      {slide.title !== undefined && (
        <h1 lang={slide.title.locale} className={`text-center font-bold text-balance ${media ? 'text-d-title' : 'text-d-hero'}`}>
          {slide.title.text}
        </h1>
      )}
      {slide.video !== undefined ? (
        <QuestionVideo key={slide.id} video={slide.video} sizeClass="aspect-video w-full max-w-[min(100%,calc(70dvh*16/9))]" />
      ) : (
        slide.image_url !== undefined && (
          <img
            src={slide.image_url}
            alt=""
            className="min-h-0 max-w-full flex-1 rounded-2 border-[length:var(--bw-2)] border-ink object-contain shadow-(--shadow-stamp)"
          />
        )
      )}
    </section>
  )
}
