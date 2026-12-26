import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties, type JSX, type KeyboardEvent, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'

import { isApiError } from '@/api/client'
import type { Question, QuestionValues, Quiz, QuizSlide } from '@/api/types'
import { Icon } from '@/components/Icon'
import { optionTypes } from '@/lib/keyboard'
import { plainText } from '@/lib/richText'

import { amountText } from './amount'
import { moveId, moveTo, slideMove, slidePayload, slideValues, truncate } from './contentLogic'
import { useContextMenu, type MenuItem } from './menuContext'
import { ErrorAlert } from './ErrorAlert'
import { errorText } from './errorText'
import { ImportPanel } from './ImportPanel'
import { PasteDialog } from './PasteDialog'
import { QuestionEditor, type EditorHandle } from './QuestionEditor'
import { ThemeDot } from './QuestionScene'
import type { Panel } from './QuestionToolbar'
import { QuizFrame } from './QuizFrame'
import { SlideEditor } from './SlideEditor'
import { deleteQuestion, deleteSlide, downloadImportTemplate, duplicateQuestion, importQuestions, invalidateContent, listQuestions, listSlides, listThemes, reorderQuestions, restoreQuestion, setQuestionValues, studioKeys, updateSlide } from './studioApi'
import { resolveText } from './studioLogic'
import { themeLook, themeSegment } from './themeCatalog'
import { useToast } from './toastContext'
import { UnsavedChangesPrompt } from './UnsavedChanges'
import { useFlip } from './useFlip'
import { btnIcon, btnPrimary, btnSecondary, errorCls, helpCls, panelCls } from './ui'
import { useUnsavedChanges } from './useUnsavedChanges'

/** Rota: /studio/quizzes/:quizId — Kahoot tarzı editör (soru şeridi + slayt + ayarlar; DESIGN §5.4). */
export default function QuizEditorPage(): JSX.Element {
  return <QuizFrame editor>{(q, status) => <EditorView quiz={q} status={status} />}</QuizFrame>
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

/** Kaydırılan şeritte seçili öğeyi görünür kılar; sayfayı kaydırmaz. */
function useReveal(ref: RefObject<HTMLElement | null>, key: string): void {
  useEffect(() => {
    const box = ref.current
    const el = box?.querySelector('[aria-current="true"]')
    if (box == null || el == null) return
    const [a, b] = [el.getBoundingClientRect(), box.getBoundingClientRect()]
    if (a.top < b.top || a.bottom > Math.min(b.bottom, window.innerHeight)) box.scrollTop += a.top - b.top - b.height / 3
    if (a.left < b.left || a.right > b.right) box.scrollLeft += a.left - b.left - 20
  }, [ref, key])
}

const ARROW = 'grid min-h-6.5 min-w-7.5 place-items-center rounded-1 hover:bg-hover disabled:opacity-40'
const ROW = 'flex items-stretch rounded-1 max-md:shrink-0'

function EditorView({ quiz, status }: { quiz: Quiz; status: HTMLElement | null }): JSX.Element {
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
  const [pasting, setPasting] = useState(false)
  const [announce, setAnnounce] = useState('')
  // Sürüklenen soru ve bırakılınca oluşacak sıranın önizlemesi; kayıt bitene kadar ekranda kalır.
  const [drag, setDrag] = useState<string | null>(null)
  const [preview, setPreview] = useState<string[] | null>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  const bandRef = useRef<HTMLElement>(null)
  const editorRef = useRef<EditorHandle>(null)
  // Soru değişse de açık kalan araç çubuğu paneli ve önizleme.
  const [panel, setPanel] = useState<Panel | null>(null)
  const [previewing, setPreviewing] = useState(true)
  const slidesQuery = useQuery({ queryKey: studioKeys.slides(quiz.id), queryFn: () => listSlides(quiz.id), retry: false })
  const questions = query.data ?? []
  const themesQuery = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes, retry: false, enabled: quiz.theme_id !== null || questions.some((q) => q.theme_id !== null) })
  const lookOf = (q: Question | undefined): ReturnType<typeof themeLook> => {
    const id = q?.theme_id ?? quiz.theme_id
    return themeLook(i18n, themesQuery.data?.find((th) => th.id === id))
  }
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
  useReveal(stripRef, `${current?.key ?? ''}:${String(questions.length)}`)
  useReveal(bandRef, `${current?.key ?? ''}:${String(questions.length)}`)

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
  // Bildirimdeki "Geri al": sayfadan çıkılmış olsa da çalışır.
  const undo = async (write: () => Promise<Question[]>, after?: () => void): Promise<void> => {
    try {
      qc.setQueryData(studioKeys.questions(quiz.id), await write())
      after?.()
      notify(t('undo.done'))
      await invalidateContent(qc, quiz.id, [studioKeys.slides(quiz.id), studioKeys.themes()])
    } catch {
      notify(t('undo.failed'))
    }
  }
  const values = useMutation({
    mutationFn: (items: QuestionValues[]) => setQuestionValues(quiz.id, items),
    onSuccess: async (rows, items) => {
      qc.setQueryData(studioKeys.questions(quiz.id), rows)
      editorRef.current?.adopt(items)
      await invalidateContent(qc, quiz.id, [studioKeys.themes()])
    },
  })
  // Açık sorunun kendi değeri zaten kaydedilir; aralık (ve geri alma) yalnız ötekilere dokunur.
  const applyRange = async (value: Omit<QuestionValues, 'id'>, from: number, to: number): Promise<void> => {
    const vote = currentQuestion?.type === 'versus'
    const fits = (q: Question): boolean =>
      value.points !== undefined ? q.type !== 'versus' : value.time_limit_sec !== undefined ? (q.type === 'versus') === vote : true
    const inRange = questions.slice(from - 1, to).filter(fits)
    const targets = inRange.filter((q) => q.id !== currentQuestion?.id)
    const old = targets.map((q): QuestionValues => ({
      id: q.id,
      ...(value.time_limit_sec !== undefined ? { time_limit_sec: q.time_limit_sec } : {}),
      ...(value.points !== undefined ? { points: q.points } : {}),
      ...(value.theme_id !== undefined ? { theme_id: q.theme_id } : {}),
    }))
    const message = t(value.points !== undefined ? 'range.applied_points' : value.time_limit_sec !== undefined ? 'range.applied_time' : 'range.applied_theme', { count: inRange.length })
    if (targets.length === 0) {
      notify(message)
      return
    }
    try {
      await values.mutateAsync(targets.map((q) => ({ id: q.id, ...value })))
    } catch {
      return // ErrorAlert gösterir
    }
    notify(message, {
      label: t('undo.action'),
      run: () => void undo(() => setQuestionValues(quiz.id, old), () => editorRef.current?.adopt(old)),
    })
  }
  const remove = useMutation({
    mutationFn: (q: Question) => deleteQuestion(q.id),
    onSuccess: async (_r, q) => {
      notify(t('question.deleted'), {
        label: t('undo.action'),
        run: () =>
          void undo(
            () => restoreQuestion(quiz.id, q.id),
            () => {
              if (!unsafeRef.current) setSel({ key: q.id, id: q.id })
            },
          ),
      })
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
  const busy = reorder.isPending || duplicate.isPending || remove.isPending || moveSlide.isPending || removeSlide.isPending || values.isPending

  // Açık editörde kaybolacak değişiklik varken başka öğeye geçiş onay ister (rota değişimi için de).
  const [unsafe, setUnsafe] = useState(false)
  const unsafeRef = useRef(false)
  const onUnsafe = useCallback((v: boolean): void => {
    unsafeRef.current = v
    setUnsafe(v)
  }, [])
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
            className={ARROW}
            disabled={to === null || busy}
            aria-label={t(dir === -1 ? 'slide.move_up' : 'slide.move_down', { title: truncate(slideText(s), 40) })}
            onClick={() => {
              if (to !== null) moveSlide.mutate({ s, to })
            }}
          >
            <Icon name={dir === -1 ? 'arrow-up' : 'arrow-down'} className="size-4.5 max-md:-rotate-90" />
          </button>
        )
      }
      return (
        <li
          key={s.id}
          data-flip={s.id}
          className={`${ROW} border-(length:--bw-1) border-dashed border-edge ${current?.id === s.id ? 'nav-fade max-md:w-62.5' : 'max-md:w-47.5 hover:bg-hover'}`}
          onContextMenu={(e) => {
            const to = (dir: -1 | 1) => slideMove(ids, slides, s.id, dir)
            const step = (dir: -1 | 1) => () => {
              const next = to(dir)
              if (next !== null) moveSlide.mutate({ s, to: next })
            }
            openMenu(
              e,
              slideText(s),
              [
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
              ],
              { detail: t('slide.label') },
            )
          }}
        >
          <button
            type="button"
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-1 p-2 pl-2.5 text-left"
            aria-current={current?.id === s.id ? 'true' : undefined}
            onClick={() => {
              selectSlide(s)
            }}
          >
            <Icon name="photo" className="size-4.5 text-ink-muted" />
            <span className="sr-only">{t('slide.label')}: </span>
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{slideText(s)}</span>
          </button>
          {current?.id === s.id && (
            <div className="flex flex-col justify-center max-md:flex-row max-md:items-center">
              {arrow(-1)}
              {arrow(1)}
            </div>
          )}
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
    } else if (e.altKey && e.code === 'KeyD' && !optionTypes(e) && currentQuestion !== undefined && !busy) {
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

  const typeTag = (q: Question): string => (q.type === 'true_false' ? t('question.meta_tf') : q.type === 'numeric' ? t('question.meta_numeric') : q.type === 'versus' ? t('question.types.versus') : '')
  const slideText = (s: QuizSlide): string =>
    resolveText(s.title, [i18n.language, def]) || (s.video_id !== null ? t('question.meta_video') : t('question.meta_image'))
  const warn = (q: Question): boolean => (q.text[def] ?? '').trim() === '' || q.options.some((o) => (o.text[def] ?? '').trim() === '') || (q.entries ?? []).some((e) => (e.text[def] ?? '').trim() === '')

  const questionMenu = (q: Question, i: number): MenuItem[] => [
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
  ]
  const moveButton = (q: Question, i: number, dir: -1 | 1): JSX.Element => (
    <button
      type="button"
      className={ARROW}
      disabled={busy || (dir === -1 ? i === 0 : i === shown.length - 1)}
      aria-label={t(dir === -1 ? 'question.move_up' : 'question.move_down', { n: i + 1 })}
      onClick={() => {
        move(q, dir)
      }}
    >
      <Icon name={dir === -1 ? 'arrow-up' : 'arrow-down'} className="size-4.5 max-md:-rotate-90" />
    </button>
  )

  return (
    <div className="flex flex-col gap-4 md:pb-24" style={{ '--tint': lookOf(currentQuestion).tint } as CSSProperties} onKeyDown={onKeyDown}>
      <div aria-live="polite" className="sr-only">
        {announce}
      </div>
      {questions.length > 0 && (
        <nav ref={bandRef} aria-label={t('editor.theme_band')} data-keep-panel="" className="-mx-1 -mb-1 flex gap-1.25 overflow-x-auto p-1">
          {questions.map((q, i) => {
            const look = lookOf(q)
            return (
              <button
                key={q.id}
                type="button"
                aria-current={current?.id === q.id ? 'true' : undefined}
                aria-label={`${t('question.number', { n: i + 1 })}: ${look.name}`}
                title={look.name}
                className="h-6.5 min-w-7.5 flex-1 rounded-[0.4375rem] text-xs font-bold ring-1 ring-ink/15 ring-inset hover:brightness-125 aria-[current=true]:outline-2 aria-[current=true]:outline-offset-2 aria-[current=true]:outline-ink"
                style={{ background: themeSegment(look.colors), color: look.colors.text }}
                onClick={() => {
                  select(q)
                }}
              >
                {i + 1}
              </button>
            )
          })}
        </nav>
      )}
      <ErrorAlert error={reorder.error ?? duplicate.error ?? remove.error ?? moveSlide.error ?? removeSlide.error ?? values.error} />
      <div className="grid items-start gap-5 max-md:gap-4 md:grid-cols-[14.5rem_minmax(0,1fr)]">
      <div
        ref={stripRef}
        data-keep-panel=""
        className={`${panelCls} flex min-w-0 gap-1.5 overflow-auto p-2! max-md:items-stretch md:sticky md:top-4 md:max-h-[calc(100dvh-2rem)] md:flex-col`}
      >
        <ol
          ref={listRef}
          aria-label={t('question.list')}
          className="relative flex gap-1.5 md:flex-col"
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
          {shown.map((q, i) => {
            const on = current?.id === q.id
            const look = lookOf(q)
            return (
              <Fragment key={q.id}>
                <li
                  data-flip={q.id}
                  draggable={!busy}
                  className={`${ROW} ${on ? 'nav-fade max-md:w-62.5' : 'max-md:w-47.5 hover:bg-hover'} ${drag === q.id ? 'opacity-50' : ''}`}
                  onContextMenu={(e) => {
                    openMenu(e, textOf(q), questionMenu(q, i), { detail: `${t('question.number', { n: i + 1 })}, ${look.name}`, tint: look.tint })
                  }}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('text/plain', q.id)
                    setDrag(q.id)
                    setPreview(questions.map((x) => x.id))
                  }}
                  onDragOver={(e) => {
                    if (drag === null || preview === null || drag === q.id) return
                    // Kart, imleç hedefin ortasını geçince yer değiştirir; eşit olmayan boylarda titremeyi önler. Dar ekranda şerit yataydır.
                    const from = preview.indexOf(drag)
                    const r = e.currentTarget.getBoundingClientRect()
                    const flat = getComputedStyle(e.currentTarget.parentElement ?? e.currentTarget).flexDirection === 'row'
                    const past = flat ? e.clientX - (r.left + r.width / 2) : e.clientY - (r.top + r.height / 2)
                    if (from < i ? past >= 0 : past <= 0) setPreview(moveTo(preview, drag, i) ?? preview)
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
                    className="grid min-w-0 flex-1 grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 gap-y-0.5 rounded-1 p-2.5 text-left"
                    aria-current={on ? 'true' : undefined}
                    onClick={() => {
                      select(q)
                    }}
                  >
                    <span className="text-ink-muted">{i + 1}</span>
                    <span className="truncate font-semibold">{textOf(q)}</span>
                    <span className="col-start-2 flex min-w-0 items-center gap-1.5 text-xs text-ink-muted">
                      <span className="shrink-0 truncate">{[typeTag(q), amountText(i18n, 'time', q.time_limit_sec)].filter(Boolean).join(' · ')}</span>
                      {warn(q) && (
                        <span className="text-warn" role="img" aria-label={t('editor.incomplete')}>
                          <Icon name="alert-triangle" className="size-3.75" />
                        </span>
                      )}
                      {q.theme_id !== null && themesQuery.data !== undefined && (
                        <>
                          <ThemeDot colors={look.colors} />
                          <span className="sr-only">{t('form.theme')}: </span>
                          <span className="truncate">{look.name}</span>
                        </>
                      )}
                    </span>
                  </button>
                  {on && (
                    <div className="flex flex-col justify-center max-md:flex-row max-md:items-center">
                      {moveButton(q, i, -1)}
                      {moveButton(q, i, 1)}
                    </div>
                  )}
                </li>
                {slideItems(q.id)}
              </Fragment>
            )
          })}
        </ol>
        <button type="button" className={`${btnSecondary} shrink-0 border-dashed`} aria-keyshortcuts="Control+Enter" onClick={addAfter}>
          <Icon name="plus" className="size-4.5" />
          {t('question.add')}
        </button>
        <div className="flex shrink-0 gap-1.5">
          <button type="button" className={`${btnSecondary} flex-1 border-dashed`} onClick={addSlide}>
            <Icon name="plus" className="size-4.5" />
            {t('slide.add')}
          </button>
          <button
            type="button"
            className={btnIcon}
            aria-haspopup="menu"
            aria-label={t('editor.more_add')}
            title={t('editor.more_add')}
            onClick={(e) => {
              openMenu(e, t('editor.more_add'), [
                {
                  icon: 'clipboard-text',
                  label: t('paste.title'),
                  onSelect: () => {
                    setPasting(true)
                  },
                },
                {
                  icon: 'file-import',
                  label: t('import.open'),
                  onSelect: () => {
                    setImporting(true)
                  },
                },
              ])
            }}
          >
            <Icon name="dots" />
          </button>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <UnsavedChangesPrompt
          open={pending !== null || routeBlocker.state === 'blocked'}
          onLeave={() => {
            const go = pending
            setPending(null)
            onUnsafe(false)
            if (go !== null) go()
            else routeBlocker.proceed?.()
          }}
          onStay={() => {
            setPending(null)
            routeBlocker.reset?.()
          }}
        />
        {pasting && (
          <PasteDialog
            quiz={quiz}
            onClose={() => {
              setPasting(false)
            }}
            onAdded={async (ids) => {
              notify(t('paste.done', { count: ids.length }))
              await invalidateContent(qc, quiz.id, [studioKeys.questions(quiz.id)])
              const first = ids[0]
              if (first !== undefined && !unsafeRef.current) setSel({ key: first, id: first })
            }}
          />
        )}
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
            onUnsafeChange={onUnsafe}
            onDeleted={() => {
              const q = questions.find((x) => x.id === current.slide?.after) ?? questions[0]
              setSel(q !== undefined ? { key: q.id, id: q.id } : null)
            }}
          />
        ) : current !== null && current.slide === undefined && (current.id === null || currentQuestion !== undefined) ? (
          <QuestionEditor
            key={current.key}
            quiz={quiz}
            ref={editorRef}
            questions={questions}
            status={status}
            panel={panel}
            onPanel={setPanel}
            preview={previewing}
            onPreview={setPreviewing}
            busy={busy}
            {...(index >= 0 ? { number: index + 1 } : {})}
            {...(currentQuestion !== undefined ? { question: currentQuestion } : {})}
            {...(current.afterId !== undefined ? { afterId: current.afterId } : {})}
            onSaved={(saved, created) => {
              if (created) setSel((s) => (s?.key === current.key ? { key: current.key, id: saved.id } : s))
            }}
            onUnsafeChange={onUnsafe}
            onDuplicate={() => {
              if (currentQuestion !== undefined) duplicate.mutate(currentQuestion)
            }}
            onRemove={() => {
              if (currentQuestion !== undefined) remove.mutate(currentQuestion)
            }}
            onTheme={async (themeId) => {
              if (currentQuestion !== undefined) await values.mutateAsync([{ id: currentQuestion.id, theme_id: themeId }])
            }}
            onRange={(value, from, to) => void applyRange(value, from, to)}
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
    </div>
  )
}
