import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useRef, useState, type JSX, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'

import { isApiError } from '@/api/client'
import type { Question, Quiz, QuizSlide, StudioTheme } from '@/api/types'
import { plainText } from '@/lib/richText'

import { ConfirmInline } from './ConfirmInline'
import { moveId, moveTo, slideMove, slidePayload, slideValues, truncate } from './contentLogic'
import { useContextMenu } from './menuContext'
import { ErrorAlert } from './ErrorAlert'
import { errorText } from './errorText'
import { ImportPanel } from './ImportPanel'
import { QuestionEditor } from './QuestionEditor'
import { QuestionThemePanel } from './QuestionThemePanel'
import { QuizFrame } from './QuizFrame'
import { SlideEditor } from './SlideEditor'
import { deleteQuestion, deleteSlide, downloadImportTemplate, duplicateQuestion, importQuestions, invalidateContent, listQuestions, listSlides, listThemes, reorderQuestions, studioKeys, updateSlide } from './studioApi'
import { resolveText } from './studioLogic'
import { themeName } from './themeCatalog'
import { useToast } from './toastContext'
import { UnsavedChangesPrompt } from './UnsavedChanges'
import { useFlip } from './useFlip'
import { btnPrimary, btnSecondary, errorCls, helpCls, panelCls } from './ui'
import { useUnsavedChanges } from './useUnsavedChanges'

/** Rota: /studio/quizzes/:quizId — Kahoot tarzı editör (soru şeridi + slayt + ayarlar; DESIGN §5.4). */
export default function QuizEditorPage(): JSX.Element {
  return <QuizFrame wide>{(q) => <EditorView quiz={q} />}</QuizFrame>
}

/**
 * `id` boşsa kaydedilmemiş yeni soru taslağı; `key` editörün kimliğidir (ilk kayıtta sökülmemesi için sabit kalır).
 * `slide` doluysa seçim bir ara slayttır (`id` slayt kimliği, yeni slaytta null; `slide.after` bağlandığı soru).
 */
interface Selection {
  key: string
  id: string | null
  afterId?: string
  slide?: { after: string | null }
}

let draftSeq = 0
/** Taslak editörünün kimliği; her çağrıda yeni. */
function draftKey(prefix: string): string {
  draftSeq += 1
  return `${prefix}-${String(draftSeq)}`
}

/** Soru şeridinde sorunun kendi teması: zemin ve ana renkten iki renkli nokta ile adı. */
function ThemeTag({ theme }: { theme: StudioTheme | undefined }): JSX.Element | null {
  const { t, i18n } = useTranslation('studio')
  if (theme === undefined) return null
  const { background = 'transparent', primary = 'transparent' } = theme.colors
  return (
    <span className="flex max-w-full items-center gap-1.5 text-xs font-semibold">
      <span
        aria-hidden="true"
        className="size-3.5 shrink-0 rounded-full border-(length:--bw-1) border-edge"
        style={{ background: `linear-gradient(135deg, ${background} 50%, ${primary} 50%)` }}
      />
      <span className="sr-only">{t('form.theme')}: </span>
      <span className="truncate">{themeName(i18n, theme)}</span>
    </span>
  )
}

function EditorView({ quiz }: { quiz: Quiz }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const openMenu = useContextMenu()
  const query = useQuery({ queryKey: studioKeys.questions(quiz.id), queryFn: () => listQuestions(quiz.id), retry: false })
  const [sel, setSel] = useState<Selection | null>(null)
  // "Soruya git" bağlantısı soruyu gezinme durumunda taşır; her gezinme bir kez uygulanır.
  const location = useLocation()
  const asked = (location.state as { question?: string } | null)?.question
  const [handled, setHandled] = useState('')
  if (asked !== undefined && handled !== location.key) {
    setHandled(location.key)
    setSel({ key: asked, id: asked })
  }
  const [importing, setImporting] = useState(false)
  const [announce, setAnnounce] = useState('')
  // Sürüklenen soru ve bırakılınca oluşacak sıranın önizlemesi; kayıt bitene kadar ekranda kalır.
  const [drag, setDrag] = useState<string | null>(null)
  const [preview, setPreview] = useState<string[] | null>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const slidesQuery = useQuery({ queryKey: studioKeys.slides(quiz.id), queryFn: () => listSlides(quiz.id), retry: false })
  const questions = query.data ?? []
  const themesQuery = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes, retry: false, enabled: questions.some((q) => q.theme_id !== null) })
  const themeOf = (q: Question): StudioTheme | undefined => themesQuery.data?.find((th) => th.id === q.theme_id)
  const slides = slidesQuery.data ?? []
  const shown = preview === null ? questions : preview.flatMap((id) => questions.filter((q) => q.id === id))
  useFlip(listRef, [...shown.map((q) => q.id), ...slides.map((s) => `${s.id}:${s.after_question_id ?? ''}:${String(s.position)}`)].join())
  const slidesAfter = (after: string | null): QuizSlide[] => slides.filter((s) => s.after_question_id === after).sort((a, b) => a.position - b.position)
  const def = quiz.default_locale
  const textOf = (q: Question): string => plainText(resolveText(q.text, [i18n.language, def])) || t('question.untitled')
  const first = questions[0]
  const current: Selection | null = sel ?? (first !== undefined ? { key: first.id, id: first.id } : null)
  const currentSlide = current?.slide !== undefined && current.id !== null ? slides.find((s) => s.id === current.id) : undefined
  const currentQuestion = current !== null && current.slide === undefined && current.id !== null ? questions.find((q) => q.id === current.id) : undefined
  const index = currentQuestion !== undefined ? questions.indexOf(currentQuestion) : -1

  const reorder = useMutation({
    mutationFn: (ids: string[]) => reorderQuestions(quiz.id, ids),
    onSuccess: async (rows) => {
      qc.setQueryData(studioKeys.questions(quiz.id), rows)
      await invalidateContent(qc, quiz.id, [])
    },
    onError: async () => {
      await qc.invalidateQueries({ queryKey: studioKeys.questions(quiz.id) })
    },
    onSettled: () => {
      setPreview(null)
    },
  })
  const duplicate = useMutation({
    mutationFn: (q: Question) => duplicateQuestion(q.id),
    onSuccess: async (copy) => {
      notify(t('question.duplicated'))
      await invalidateContent(qc, quiz.id, [studioKeys.questions(quiz.id)])
      setSel({ key: copy.id, id: copy.id })
    },
  })
  const remove = useMutation({
    mutationFn: (q: Question) => deleteQuestion(q.id),
    onSuccess: async (_r, q) => {
      notify(t('question.deleted'))
      // Menüden başka bir soru silindiyse açık editör (ve kaydedilmemiş değişikliği) yerinde kalır.
      if (current?.id === q.id) {
        const i = questions.findIndex((x) => x.id === q.id)
        const next = questions[i + 1] ?? questions[i - 1]
        setSel(next !== undefined ? { key: next.id, id: next.id } : null)
      }
      await invalidateContent(qc, quiz.id, [studioKeys.questions(quiz.id), studioKeys.slides(quiz.id)])
    },
    onError: async () => {
      await qc.invalidateQueries({ queryKey: studioKeys.questions(quiz.id) })
    },
  })
  const moveSlide = useMutation({
    mutationFn: ({ s, to }: { s: QuizSlide; to: { after: string | null; position: number } }) =>
      updateSlide(s.id, { ...slidePayload(slideValues(s), quiz.content_locales, to.after), position: to.position }),
    onSuccess: async (saved) => {
      setSel((cur) => (cur?.id === saved.id ? { key: saved.id, id: saved.id, slide: { after: saved.after_question_id } } : cur))
      await qc.invalidateQueries({ queryKey: studioKeys.slides(quiz.id) })
    },
  })
  const removeSlide = useMutation({
    mutationFn: (s: QuizSlide) => deleteSlide(s.id),
    onSuccess: async (_r, s) => {
      notify(t('slide.deleted'))
      if (current?.id === s.id) {
        const q = questions.find((x) => x.id === s.after_question_id) ?? first
        setSel(q !== undefined ? { key: q.id, id: q.id } : null)
      }
      await qc.invalidateQueries({ queryKey: studioKeys.slides(quiz.id) })
    },
  })
  const busy = reorder.isPending || duplicate.isPending || remove.isPending || moveSlide.isPending || removeSlide.isPending

  // Açık editörde kaybolacak değişiklik varken başka öğeye geçiş onay ister (rota değişimi için de).
  const [unsafe, setUnsafe] = useState(false)
  const [pending, setPending] = useState<(() => void) | null>(null)
  const routeBlocker = useUnsavedChanges(unsafe)
  const leave = (go: () => void): void => {
    if (unsafe) setPending(() => go)
    else go()
  }
  const slideSel = (s: QuizSlide): Selection => ({ key: s.id, id: s.id, slide: { after: s.after_question_id } })
  const select = (q: Question): void => {
    leave(() => {
      setSel({ key: q.id, id: q.id })
    })
  }
  const addAfter = (): void => {
    leave(() => {
      setSel({ key: draftKey('draft'), id: null, ...(currentQuestion !== undefined ? { afterId: currentQuestion.id } : {}) })
    })
  }
  const addSlide = (): void => {
    const after = currentQuestion?.id ?? (current?.slide !== undefined ? current.slide.after : (questions.at(-1)?.id ?? null))
    leave(() => {
      setSel({ key: draftKey('slide-draft'), id: null, slide: { after } })
    })
  }
  const selectSlide = (s: QuizSlide): void => {
    leave(() => {
      setSel(slideSel(s))
    })
  }
  const slideItems = (after: string | null): JSX.Element[] =>
    slidesAfter(after).map((s) => {
      const ids = questions.map((q) => q.id)
      const arrow = (dir: -1 | 1): JSX.Element => {
        const to = slideMove(ids, slides, s.id, dir)
        return (
          <button
            type="button"
            className="min-h-7 min-w-8 rounded-1 text-sm hover:bg-hover disabled:opacity-40"
            disabled={to === null || busy}
            aria-label={t(dir === -1 ? 'slide.move_up' : 'slide.move_down', { title: truncate(slideText(s), 40) })}
            onClick={() => {
              if (to !== null) moveSlide.mutate({ s, to })
            }}
          >
            <span aria-hidden="true">{dir === -1 ? '↑' : '↓'}</span>
          </button>
        )
      }
      return (
        <li
          key={s.id}
          data-flip={s.id}
          className={`group flex items-stretch gap-1 rounded-2 border-(length:--bw-2) border-dashed ${current?.id === s.id ? 'border-accent bg-paper' : 'border-line'}`}
          onContextMenu={(e) => {
            const to = (dir: -1 | 1) => slideMove(ids, slides, s.id, dir)
            const step = (dir: -1 | 1) => () => {
              const next = to(dir)
              if (next !== null) moveSlide.mutate({ s, to: next })
            }
            openMenu(e, slideText(s), [
              {
                icon: 'edit',
                label: t('theme.edit_short'),
                onSelect: () => {
                  selectSlide(s)
                },
              },
              { icon: 'arrow-up', group: true, label: t('menu.move_up'), disabled: busy || to(-1) === null, onSelect: step(-1) },
              { icon: 'arrow-down', label: t('menu.move_down'), disabled: busy || to(1) === null, onSelect: step(1) },
              {
                icon: 'trash',
                tone: 'danger',
                group: true,
                label: t('editor.delete'),
                disabled: busy,
                confirm: { message: t('slide.delete_confirm'), yes: t('slide.delete_yes') },
                onSelect: () => {
                  removeSlide.mutate(s)
                },
              },
            ])
          }}
        >
          <button
            type="button"
            className="flex min-h-11 min-w-0 flex-1 flex-col items-start gap-0.5 rounded-1 p-2 text-left hover:bg-hover"
            aria-current={current?.id === s.id ? 'true' : undefined}
            onClick={() => {
              selectSlide(s)
            }}
          >
            <span className="font-mono text-xs font-bold text-ink-muted">{t('slide.label')}</span>
            <span className="w-full text-sm leading-tight break-words">{truncate(slideText(s), 60)}</span>
          </button>
          <div className={`flex flex-col justify-center ${current?.id === s.id ? '' : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'}`}>
            {arrow(-1)}
            {arrow(1)}
          </div>
        </li>
      )
    })
  const apply = (next: string[] | null, id: string): void => {
    if (next === null || reorder.isPending) {
      setPreview(null)
      return
    }
    setAnnounce(t('question.moved', { position: next.indexOf(id) + 1, total: next.length }))
    reorder.mutate(next)
  }
  const move = (q: Question, dir: -1 | 1): void => {
    apply(
      moveId(
        questions.map((x) => x.id),
        q.id,
        dir,
      ),
      q.id,
    )
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault()
      addAfter()
    } else if (e.altKey && (e.code === 'ArrowUp' || e.code === 'ArrowDown') && currentQuestion !== undefined) {
      e.preventDefault()
      const dir = e.code === 'ArrowUp' ? -1 : 1
      if (e.shiftKey) move(currentQuestion, dir)
      else {
        const other = questions[index + dir]
        if (other !== undefined) select(other)
      }
    } else if (e.altKey && e.code === 'KeyD' && currentQuestion !== undefined && !busy) {
      e.preventDefault()
      duplicate.mutate(currentQuestion)
    }
  }

  if (query.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {t('status.loading')}
      </p>
    )
  }
  if (query.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className={errorCls}>{errorText(i18n, isApiError(query.error) ? query.error.code : 'unknown')}</p>
        <button
          type="button"
          className={btnSecondary}
          onClick={() => {
            void query.refetch()
          }}
        >
          {t('status.retry')}
        </button>
      </div>
    )
  }

  const meta = (q: Question): string =>
    [q.type === 'true_false' && t('question.meta_tf'), q.type === 'numeric' && t('question.meta_numeric'), q.type === 'versus' && t('question.meta_versus', { n: q.entries?.length ?? 0 }), t('question.meta_time', { n: q.time_limit_sec }), q.image_asset_id !== null && t('question.meta_image'), q.video_id !== null && t('question.meta_video'), q.audio_asset_id !== null && t('question.meta_audio')]
      .filter(Boolean)
      .join(' · ')
  const slideText = (s: QuizSlide): string =>
    resolveText(s.title, [i18n.language, def]) || (s.video_id !== null ? t('question.meta_video') : t('question.meta_image'))
  const warn = (q: Question): boolean => (q.text[def] ?? '').trim() === '' || q.options.some((o) => (o.text[def] ?? '').trim() === '') || (q.entries ?? []).some((e) => (e.text[def] ?? '').trim() === '')

  return (
    <div className="grid gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]" onKeyDown={onKeyDown}>
      <div aria-live="polite" className="sr-only">
        {announce}
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <ErrorAlert error={reorder.error ?? duplicate.error ?? remove.error ?? moveSlide.error ?? removeSlide.error} />
        <ol
          ref={listRef}
          aria-label={t('question.list')}
          className="relative flex max-h-[70dvh] flex-col gap-2 overflow-y-auto"
          onDragOver={(e) => {
            if (drag !== null) e.preventDefault()
          }}
          onDrop={(e) => {
            if (drag === null || preview === null) return
            e.preventDefault()
            setDrag(null)
            apply(preview.join() === questions.map((x) => x.id).join() ? null : preview, drag)
          }}
        >
          {slideItems(null)}
          {shown.map((q, i) => (
            <Fragment key={q.id}>
              <li
                data-flip={q.id}
                draggable={!busy}
                className={`group flex items-stretch gap-1 rounded-2 border-(length:--bw-2) ${current?.id === q.id ? 'border-accent bg-paper' : 'border-line bg-transparent'} ${drag === q.id ? 'opacity-50' : ''}`}
                onContextMenu={(e) => {
                  openMenu(e, textOf(q), [
                    {
                      icon: 'edit',
                      label: t('theme.edit_short'),
                      onSelect: () => {
                        select(q)
                      },
                    },
                    {
                      icon: 'copy',
                      label: t('question.duplicate'),
                      disabled: busy,
                      onSelect: () => {
                        leave(() => {
                          duplicate.mutate(q)
                        })
                      },
                    },
                    {
                      icon: 'arrow-up',
                      group: true,
                      label: t('menu.move_up'),
                      disabled: busy || i === 0,
                      onSelect: () => {
                        move(q, -1)
                      },
                    },
                    {
                      icon: 'arrow-down',
                      label: t('menu.move_down'),
                      disabled: busy || i === shown.length - 1,
                      onSelect: () => {
                        move(q, 1)
                      },
                    },
                    {
                      icon: 'trash',
                      tone: 'danger',
                      group: true,
                      label: t('editor.delete'),
                      disabled: busy,
                      confirm: { message: t('question.delete_confirm', { n: i + 1 }), yes: t('question.delete_yes') },
                      onSelect: () => {
                        remove.mutate(q)
                      },
                    },
                  ])
                }}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', q.id)
                  setDrag(q.id)
                  setPreview(questions.map((x) => x.id))
                }}
                onDragOver={(e) => {
                  if (drag === null || preview === null || drag === q.id) return
                  // Kart, imleç hedefin ortasını geçince yer değiştirir; eşit olmayan yüksekliklerde titremeyi önler.
                  const from = preview.indexOf(drag)
                  const r = e.currentTarget.getBoundingClientRect()
                  const mid = r.top + r.height / 2
                  if (from < i ? e.clientY >= mid : e.clientY <= mid) setPreview(moveTo(preview, drag, i) ?? preview)
                }}
                onDragEnd={() => {
                  // Bırakma liste dışında kaldıysa önizleme geri kayar.
                  if (drag === null) return
                  setDrag(null)
                  setPreview(null)
                }}
              >
                <button
                  type="button"
                  className="flex min-h-14 min-w-0 flex-1 flex-col items-start gap-1 rounded-1 p-2 text-left hover:bg-hover"
                  aria-current={current?.id === q.id ? 'true' : undefined}
                  onClick={() => {
                    select(q)
                  }}
                >
                  <span className="font-mono text-xs font-bold text-ink-muted">
                    {String(i + 1).padStart(2, '0')}
                    {warn(q) && (
                      <span className="ml-2 text-warn" role="img" aria-label={t('editor.incomplete')}>
                        ⚠
                      </span>
                    )}
                  </span>
                  <span className="w-full text-sm leading-tight font-semibold break-words">{truncate(textOf(q), 60)}</span>
                  <span className="font-mono text-xs text-ink-muted">{meta(q)}</span>
                  <ThemeTag theme={themeOf(q)} />
                </button>
                <div
                  className={`flex flex-col justify-center ${current?.id === q.id ? '' : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'}`}
                >
                  <button
                    type="button"
                    className="min-h-7 min-w-8 rounded-1 text-sm hover:bg-hover disabled:opacity-40"
                    disabled={i === 0 || busy}
                    aria-label={t('question.move_up', { n: i + 1 })}
                    onClick={() => {
                      move(q, -1)
                    }}
                  >
                    <span aria-hidden="true">↑</span>
                  </button>
                  <button
                    type="button"
                    className="min-h-7 min-w-8 rounded-1 text-sm hover:bg-hover disabled:opacity-40"
                    disabled={i === shown.length - 1 || busy}
                    aria-label={t('question.move_down', { n: i + 1 })}
                    onClick={() => {
                      move(q, 1)
                    }}
                  >
                    <span aria-hidden="true">↓</span>
                  </button>
                </div>
              </li>
              {slideItems(q.id)}
            </Fragment>
          ))}
        </ol>
        <div className="flex flex-col gap-2">
          <button type="button" className={`${btnSecondary} border-dashed`} aria-keyshortcuts="Control+Enter" onClick={addAfter}>
            <span aria-hidden="true">+ </span>
            {t('question.add')}
          </button>
          <button type="button" className={`${btnSecondary} border-dashed`} onClick={addSlide}>
            <span aria-hidden="true">+ </span>
            {t('slide.add')}
          </button>
          <button
            type="button"
            className={btnSecondary}
            aria-expanded={importing}
            onClick={() => {
              setImporting((v) => !v)
            }}
          >
            {t('import.open')}
          </button>
        </div>
        <p className={helpCls}>{t('editor.keys_hint')}</p>
      </div>

      <div className="flex min-w-0 flex-col gap-5">
        <UnsavedChangesPrompt
          open={pending !== null || routeBlocker.state === 'blocked'}
          onLeave={() => {
            const go = pending
            setPending(null)
            setUnsafe(false)
            if (go !== null) go()
            else routeBlocker.proceed?.()
          }}
          onStay={() => {
            setPending(null)
            routeBlocker.reset?.()
          }}
        />
        {importing && (
          <ImportPanel
            template={(lang) => downloadImportTemplate(quiz.id, lang)}
            upload={(file, mode) => importQuestions(quiz.id, file, mode)}
            onImported={() => invalidateContent(qc, quiz.id, [studioKeys.questions(quiz.id)])}
            onClose={() => {
              setImporting(false)
            }}
          />
        )}
        {current?.slide !== undefined && (current.id === null || currentSlide !== undefined) ? (
          <SlideEditor
            key={current.key}
            quiz={quiz}
            {...(currentSlide !== undefined ? { slide: currentSlide } : {})}
            afterId={current.slide.after}
            onSaved={(saved) => {
              setSel(slideSel(saved))
            }}
            onUnsafeChange={setUnsafe}
            onDeleted={() => {
              const q = questions.find((x) => x.id === current.slide?.after) ?? questions[0]
              setSel(q !== undefined ? { key: q.id, id: q.id } : null)
            }}
          />
        ) : current !== null && current.slide === undefined && (current.id === null || currentQuestion !== undefined) ? (
          <QuestionEditor
            key={current.key}
            quiz={quiz}
            total={questions.length}
            {...(index >= 0 ? { number: index + 1 } : {})}
            {...(currentQuestion !== undefined ? { question: currentQuestion } : {})}
            {...(current.afterId !== undefined ? { afterId: current.afterId } : {})}
            onSaved={(saved, created) => {
              if (created) setSel((s) => (s?.key === current.key ? { key: current.key, id: saved.id } : s))
            }}
            onUnsafeChange={setUnsafe}
            {...(currentQuestion !== undefined
              ? { themePanel: <QuestionThemePanel key={currentQuestion.id} quiz={quiz} questions={questions} question={currentQuestion} /> }
              : {})}
            actions={({ dirty }) => (
              <>
                <button
                  type="button"
                  className={btnSecondary}
                  disabled={busy || dirty || currentQuestion === undefined}
                  aria-keyshortcuts="Alt+D"
                  onClick={() => {
                    if (currentQuestion !== undefined) duplicate.mutate(currentQuestion)
                  }}
                >
                  {t('question.duplicate')}
                </button>
                <ConfirmInline
                  label={t('editor.delete')}
                  message={t('question.delete_confirm', { n: index + 1 })}
                  confirmLabel={t('question.delete_yes')}
                  pending={remove.isPending}
                  disabled={currentQuestion === undefined}
                  onConfirm={() => {
                    if (currentQuestion !== undefined) remove.mutate(currentQuestion)
                  }}
                />
              </>
            )}
          />
        ) : (
          <div className={`${panelCls} flex max-w-2xl flex-col gap-3`}>
            <p className="font-semibold">{t('question.empty_title')}</p>
            <p className={helpCls}>{t('question.empty_help')}</p>
            <div>
              <button type="button" className={btnPrimary} onClick={addAfter}>
                {t('question.add')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
