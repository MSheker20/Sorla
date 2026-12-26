import { useState, type CSSProperties, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { correctIdsOf } from '@/lib/correctOptions'
import { formatDecimal } from '@/lib/decimal'
import { questionFontFamily } from '@/lib/fonts'
import { parseRich, plainText } from '@/lib/richText'
import type { DisplayOption, DisplayState, DisplayTeam } from '@/api/types'
import { OptionShape } from '@/components/OptionTile'
import { optionPos } from '@/components/optionPos'
import { RichText } from '@/components/RichText'
import { TeamMark } from '@/components/team/TeamMark'

import { FitToHeight } from './FitToHeight'
import type { NowPlaying } from './audioQueue'
import { QuestionVideo } from './QuestionVideo'
import { groupByOption, isClosing, textTier, timeLimitOf } from './derive'
import { formatDelta, formatNumber } from './format'
import { SoundProgress, SoundWave } from './SoundWave'
import { AnswerStrip, PickedNames } from './TeamRows'
import { TimerRing } from './TimerRing'
import { VoidedQuestion } from './Notices'
import { INTRO_SWEEP_MS } from './useQuestionIntro'
import { VersusStage } from './VersusStage'

// İlk iki basamak yalnız soru boyutu (`text_size`) ya da canlı metin büyütmesiyle kullanılır.
const QUESTION_TIER = [
  'text-[7.5rem]',
  'text-[6.5rem]',
  'text-d-question',
  'text-[4.5rem]',
  'text-[3.75rem]',
  'text-[3.25rem]',
  'text-[2.75rem]',
] as const
const OPTION_TIER = ['text-d-option', 'text-[3rem]', 'text-[2.5rem]', 'text-[2.5rem]'] as const
/** Canlı metin büyütmesi: soru boyutundan bağımsız, yalnız uzunluğa göre (sığmazsa FitToHeight küçültür). */
const ZOOM_TEXT_TIER = ['text-[10rem]', 'text-[8.5rem]', 'text-[7rem]', 'text-[5.5rem]'] as const

const PASSAGE_TIER = ['text-d-option', 'text-[3rem]', 'text-[2.5rem]', 'text-[2.5rem]'] as const

/** Kalın kelime varken gövde incelir: metin zaten kalın çizildiğinden vurgu yoksa seçilmez (DESIGN §8.6). */
function baseWeight(text: string, normal: string): string {
  return parseRich(text).some((s) => s.bold) ? 'font-medium' : normal
}

interface QuestionStageProps {
  state: DisplayState
  receivedAt: number
  /** Tarayıcı sesi engelledi; "sesi aç" düğmesi. */
  audioBlocked: boolean
  onUnlockAudio: () => void
  /** Soru geçişi töreni sürüyorsa şıklar bu kadar sonra dağıtılır (ms). Soru ilk çizildiğinde sabitlenir. */
  enterDelayMs?: number
  /** Tören perdesi ekrandayken video oynatılmaz; perde kalkınca sunucunun oynat durumu uygulanır. */
  holdMedia?: boolean
  /** O an duyulan ses: soru kartında ya da şıkta gösterilir. */
  sound?: NowPlaying | null
}

/** Soru sayfası: question_shown, answering, paused, locked, revealed (DESIGN §5.1.2–5.1.5). */
export function QuestionStage({ state, receivedAt, audioBlocked, onUnlockAudio, enterDelayMs = 0, holdMedia = false, sound = null }: QuestionStageProps): JSX.Element {
  const { t, i18n } = useTranslation('display')
  const session = state.session
  const question = state.question
  // Giriş gecikmesi soru başına bir kez alınır: tören bitince değer 0'a dönse de çalışan animasyon sıçramaz.
  const sqId = question?.sq_id
  const [enter, setEnter] = useState({ sqId, delay: enterDelayMs })
  if (enter.sqId !== sqId) setEnter({ sqId, delay: enterDelayMs })
  const enterDelay = enter.sqId === sqId ? enter.delay : enterDelayMs
  // Şıklar süreyle geldiyse tören çoktan bitmiştir: gecikmeden dağıtılırlar.
  const optionsHidden = question?.options_hidden === true
  const [lateSq, setLateSq] = useState<string>()
  if (optionsHidden && lateSq !== sqId) setLateSq(sqId)
  if (session === null || question === undefined) return <VoidedQuestion />
  if (question.versus !== undefined) return <VersusStage state={state} question={question} versus={question.versus} receivedAt={receivedAt} />

  const status = session.status
  const revealed = status === 'revealed'
  // Doğru şık yalnız `revealed` iken okunur: öncesinde alan gelse bile işaretlenmez (anti-spoiler).
  const known = correctIdsOf(question)
  const correctIds = revealed && known.length > 0 ? known : undefined
  const explanation = revealed ? question.explanation?.text : undefined
  const hasPassage = question.passage !== undefined && question.passage.text !== ''
  const closing = isClosing(status, session.remaining_ms)
  // Eşitlik turunda yanıt şeridi yalnız eşit grupları gösterir (PC §5.1 tie).
  const tieIds = state.tie?.team_ids
  const stripTeams = tieIds === undefined ? state.teams : state.teams.filter((team) => tieIds.includes(team.id))
  const answeredCount = stripTeams.filter((team) => team.answered === true).length
  const picks = revealed ? groupByOption(state.teams) : new Map<string, DisplayTeam[]>()
  const counts = revealed ? (state.option_counts ?? {}) : {}
  const totalPicks = Object.values(counts).reduce((sum, n) => sum + n, 0)

  const questionLen = plainText(question.text.text).length
  const longestOption = question.options.reduce((max, o) => Math.max(max, plainText(o.text.text).length), 0)
  // Uzun soru + uzun şıklar birlikte 16:9 yüksekliğine sığmaz: soru bir basamak daha küçülür (taşma yerine).
  const crowded = questionLen > 160 && longestOption > 90
  const tier = textTier(questionLen, hasPassage ? [60, 110, 180] : [90, 160, 260])
  const video = question.video
  // Video görselin yerini alır (ikisi birlikte olmaz); yerleşim ve şık satırı kuralları aynıdır.
  const hasImage = (question.image_url !== undefined && question.image_url !== '') || video !== undefined
  // Medya önde: alt yerleşimin "medya solda, şıklar sağda" düzeni, daha büyük medya ve bir kademe küçük soru.
  const mediaFirst = hasImage && question.image_layout === 'media'
  // Canlı büyütme (host): öğeler DOM'da kalır, yalnız gizlenir; video yeniden başlamaz (DESIGN §8.6).
  const zoom = question.zoom === 'media' && !hasImage ? 'none' : (question.zoom ?? 'none')
  const hideIn = (...modes: string[]): string => (modes.includes(zoom) ? ' d-zoom-out' : '')
  // Kademe: uzunluk (281+ bir basamak daha), kalabalık şık, medya önde ve pasaj küçültür; soru boyutu büyütür.
  const shrink = tier + (crowded ? 1 : 0) + (questionLen > 380 ? 1 : 0) + (mediaFirst || hasPassage ? 1 : 0)
  const boost = question.text_size === 'huge' ? 2 : question.text_size === 'large' ? 1 : 0
  const questionSize =
    zoom === 'text'
      ? ZOOM_TEXT_TIER[textTier(questionLen, [60, 120, 220])]
      : (QUESTION_TIER[Math.max(0, Math.min(2 + shrink - boost, QUESTION_TIER.length - 1))] ?? QUESTION_TIER[2])
  // below: soru tam genişlik üstte, medya altında; side (varsayılan): medya sorunun yanında.
  const imageBelow = hasImage && (question.image_layout === 'below' || mediaFirst)
  // Alt yerleşimde (pasaj yoksa) medya solda büyük, şıklar sağda sütun: medya şıkların altına sıkışıp küçülmez.
  const beside = imageBelow && !hasPassage
  const media = (below: boolean): JSX.Element => {
    const inRow = !below || beside
    const size =
      zoom === 'media' ? (inRow ? MEDIA_ZOOM_ROW : MEDIA_ZOOM_COL)
      : (!below ? MEDIA_SIDE : beside ? (mediaFirst ? MEDIA_FIRST : MEDIA_BESIDE) : MEDIA_BELOW) + hideIn('text')
    return video !== undefined ? (
      <QuestionVideo key={`${video.id}-${String(video.start_sec)}-${String(video.end_sec)}`} video={holdMedia || zoom === 'text' ? { ...video, playing: false } : video} below={below} sizeClass={size} />
    ) : (
      <QuestionImage key={question.image_url} url={question.image_url ?? ''} below={below} sizeClass={size} />
    )
  }
  // Uzun soruda ya da yanda görsel varken halka küçülür; yazıya genişlik kalır.
  const compactRing = questionLen > 160 || (hasImage && !imageBelow)
  const stamp = lockStamp(status, session.remaining_ms)

  const numeric = question.type === 'numeric'
  // Açılışta şeridin yeri korunur (açıklama oraya yazılır; iki satırı 6rem baştan ayrılır), yoksa sahne yeniden ölçeklenir.
  // Eksi boşluk şık ızgarasının alt payını karşılar. Sınıf adı `${`'e bitişik yazılmaz: Tailwind onu üretmez.
  const footer = (
    <div className={`grid shrink-0 *:[grid-area:1/1] ${hasPassage ? 'min-w-0 flex-1 items-center' : numeric || optionsHidden ? '' : '-mt-[2.25rem] min-h-[6rem] content-start'}`}>
      {!(revealed && numeric) && !optionsHidden && (
        <div className={revealed ? 'invisible' : undefined}>
          <AnswerStrip teams={stripTeams} answered={answeredCount} enabled={status !== 'question_shown'} />
        </div>
      )}
      {revealed && explanation !== undefined && explanation !== '' && (
        <p className={`line-clamp-2 self-start text-d-meta leading-[1.2] text-ink-muted${hideIn('media')}`} lang={question.explanation?.locale}>
          <RichText text={explanation} />
        </p>
      )}
    </div>
  )

  return (
    <>
      <FitToHeight>
        <div
          key={question.sq_id}
          data-status={status}
          className={`d-enter relative grid gap-6${zoom === 'none' ? '' : ' min-h-(--fit-h) content-center'}`}
          data-zoom={zoom}
          style={{ gridTemplateColumns: hasPassage && zoom !== 'media' ? '55fr 45fr' : '1fr', fontFamily: questionFontFamily(question.font), animationDelay: 'var(--d-question-delay)', ...({ '--d-question-delay': `${String(Math.max(0, enterDelay - INTRO_SWEEP_MS))}ms` } as CSSProperties) }}
        >
          {hasPassage && (
            <section
              aria-label={t('passage')}
              className={`rounded-2 border-[length:var(--bw-2)] border-line bg-paper-2 p-6${hideIn('media')}`}
            >
              <p
                className={`${PASSAGE_TIER[textTier(plainText(question.passage?.text ?? '').length, [260, 520, 900])]} leading-[1.2] font-medium`}
                lang={question.passage?.locale}
              >
                <RichText text={question.passage?.text ?? ''} />
              </p>
            </section>
          )}

          <div className="flex flex-col gap-6">
            {/* Medya büyütmesinde medya bu satırda değilse satır (süre halkası) medyanın sağ üst köşesine biner. */}
            <div className={`flex shrink-0 items-start gap-6${zoom === 'media' && imageBelow ? ' absolute top-0 right-0 z-1 rounded-2 bg-paper p-3 shadow-(--shadow-stamp)' : ''}`}>
              <div className={`d-question relative min-w-0 flex-1 rounded-2 border-[length:var(--bw-2)] border-ink bg-paper px-6 py-5 shadow-(--shadow-stamp)${hideIn('media')}`}>
                {/* Eksik çeviride metin varsayılan dile düşer; lang, büyük harf/yazı tipi kurallarını o dile göre uygular. */}
                <h1
                  className={`${questionSize} leading-[1.1] ${baseWeight(question.text.text, 'font-extrabold')} [font-stretch:100%]`}
                  lang={question.text.locale}
                >
                  <RichText text={question.text.text} />
                </h1>
                {/* Çalan soru sesi kartın alt kenarına biner: yer kaplamaz, soru yeniden boyutlanmaz. */}
                {sound?.track.key === 'question' && (
                  <span className="absolute -bottom-[1.375rem] left-6 z-1 flex h-[2.75rem] items-center gap-4 rounded-1 border-[length:var(--bw-2)] border-ink bg-paper px-4 text-accent">
                    <SoundWave />
                    <span className="sr-only">{t('audio.playing')}</span>
                    <SoundProgress now={sound} className="h-[0.5rem] w-[16rem] rounded-pill bg-line" />
                  </span>
                )}
              </div>
              {hasImage && !imageBelow && media(false)}
              {beside && <SmallRing status={status} closing={closing} stamp={stamp} sqId={question.sq_id} remainingMs={session.remaining_ms} timeLimitMs={timeLimitOf(state)} receivedAt={receivedAt} />}
              {!hasPassage && !beside && (
                <div className="relative shrink-0">
                  {compactRing ? (
                    <div className="shrink-0" style={{ width: '14rem', height: '14rem' }}>
                      <div className="origin-top-left scale-[0.7]">
                        <TimerRing
                          status={status}
                          sqId={question.sq_id}
                          remainingMs={session.remaining_ms}
                          timeLimitMs={timeLimitOf(state)}
                          receivedAt={receivedAt}
                        />
                      </div>
                    </div>
                  ) : (
                    <TimerRing
                      status={status}
                      sqId={question.sq_id}
                      remainingMs={session.remaining_ms}
                      timeLimitMs={timeLimitOf(state)}
                      receivedAt={receivedAt}
                    />
                  )}
                  {/* Durum yazısı halkaya biner, yer kaplamaz: süre başlarken/biterken soru ve şıklar yeniden boyutlanmaz. */}
                  <div className={`absolute inset-0 z-1 flex ${compactRing ? 'justify-end' : 'justify-center'} ${stamp === 'time_up' ? 'items-center' : 'items-end'}`}>
                    <StatusChips status={status} closing={closing} stamp={stamp} />
                  </div>
                </div>
              )}
            </div>

            {imageBelow && !beside && media(true)}

            {hasPassage && (
              <div className="flex items-center gap-6">
                <SmallRing status={status} closing={closing} stamp={stamp} sqId={question.sq_id} remainingMs={session.remaining_ms} timeLimitMs={timeLimitOf(state)} receivedAt={receivedAt} />
                {/* Dar sütunda dikey yer şıklara kalsın diye şerit halkanın yanındadır. */}
                {footer}
              </div>
            )}

            {numeric ? (
              <>
                {beside && media(true)}
                {revealed && <NumericReveal correct={question.correct_value} teams={state.teams} lang={i18n.language} />}
              </>
            ) : (
              <div className={beside ? 'flex items-start gap-6' : 'contents'}>
              {beside && media(true)}
              <div className={(beside ? 'min-w-0 flex-1' : 'contents') + hideIn('text', 'media')}>
              {!optionsHidden && <OptionGrid
                options={question.options}
                locked={status === 'locked'}
                correctIds={correctIds}
                revealed={revealed}
                picks={picks}
                counts={counts}
                totalPicks={totalPicks}
                singleColumn={hasPassage || (beside && question.options.length <= 4)}
                hasImage={hasImage}
                rowMin={beside || hasPassage ? '6.5rem' : undefined}
                lang={i18n.language}
                enterDelay={lateSq === sqId ? 1 : enterDelay}
                sound={sound}
              />}
              </div>
              </div>
            )}

            {!hasPassage && footer}
          </div>
        </div>
      </FitToHeight>
      {audioBlocked && (
        <button
          type="button"
          onClick={onUnlockAudio}
          className="d-chip fixed right-(--safe-x) bottom-[1.5rem] z-(--z-overlay) cursor-pointer"
        >
          {t('audio.unlock')}
        </button>
      )}
    </>
  )
}

type LockStamp = 'locked' | 'time_up'

function lockStamp(status: string, remainingMs: number | null): LockStamp | null {
  if (status !== 'locked') return null
  // Host `close` ile erken kilitlediyse "KİLİTLENDİ", süre bittiyse "SÜRE DOLDU" (DESIGN §5.1.4).
  return remainingMs !== null && remainingMs > 0 ? 'locked' : 'time_up'
}

function StatusChips({
  status,
  closing,
  stamp,
}: {
  status: string
  closing: boolean
  stamp: LockStamp | null
}): JSX.Element | null {
  const { t } = useTranslation('display')
  if (status === 'question_shown') return <span className="d-chip">{t('state.ready')}</span>
  if (status === 'paused')
    return (
      <span className="d-chip" data-tone="warn">
        {t('state.paused')}
      </span>
    )
  if (closing)
    return (
      <span className="d-chip" data-tone="warn">
        {t('state.closing')}
      </span>
    )
  if (stamp !== null)
    return (
      <span className="d-stamp-tilt shrink-0 rounded-1 border-[length:var(--bw-3)] border-accent bg-paper px-2 py-1 font-mono text-[2.5rem] leading-none whitespace-nowrap font-semibold text-accent uppercase">
        {stamp === 'locked' ? t('state.locked') : t('state.time_up')}
      </span>
    )
  return null
}

/** Medya kutuları (rem ekranla ölçeklenir, display.css): yanda ve altta 16:9; pasajlı altta tam genişlik şerit. */
const MEDIA_SIDE = 'h-[27rem] w-[48rem]'
const MEDIA_BESIDE = 'h-[30rem] aspect-video'
const MEDIA_BELOW = 'h-[24rem] max-h-[32vh] w-full'
/** Medya önde: ekran yüksekliğinin ~%60'ı (1080p'de 608 px). */
const MEDIA_FIRST = 'h-[38rem] aspect-video'
/** Canlı medya büyütmesi: satırda kalan genişliğin tamamı, sütunda tam genişlik. */
const MEDIA_ZOOM_ROW = 'h-[calc(var(--fit-h)-6rem)] grow basis-0'
const MEDIA_ZOOM_COL = 'h-[calc(var(--fit-h)-6rem)] w-full'

function QuestionImage({ url, below = false, sizeClass }: { url: string; below?: boolean; sizeClass: string }): JSX.Element {
  const { t } = useTranslation('display')
  const [failed, setFailed] = useState(false)
  const size = sizeClass
  return (
    <div data-testid="question-image" data-layout={below ? 'below' : 'side'}
      className={`flex ${size} shrink-0 items-center justify-center overflow-hidden rounded-2 border-[length:var(--bw-2)] border-ink bg-paper-2 shadow-(--shadow-stamp)`}>
      {failed ? (
        <span className="d-slot flex size-full items-center justify-center p-4 text-center font-mono text-d-meta text-ink-muted">
          {t('image_failed')}
        </span>
      ) : (
        <img
          src={url}
          alt=""
          className="size-full object-contain"
          onError={() => {
            setFailed(true)
          }}
        />
      )}
    </div>
  )
}

interface OptionGridProps {
  options: readonly DisplayOption[]
  locked: boolean
  revealed: boolean
  correctIds: readonly string[] | undefined
  picks: Map<string, DisplayTeam[]>
  counts: Record<string, number>
  totalPicks: number
  singleColumn: boolean
  /** Görselli soruda şık satırı 9.5 rem (152 px): DESIGN §5.1.2. */
  hasImage: boolean
  /** Satır tabanını ezer (şıklar medyanın ya da pasajın yanında tek sütunken daha alçak). */
  rowMin?: string | undefined
  lang: string
  /** Şık dağıtma başlangıcı (ms); soru geçişi töreni sürerken onun sonuna kayar. */
  enterDelay: number
  sound: NowPlaying | null
}

function OptionGrid(props: OptionGridProps): JSX.Element {
  const { options, singleColumn, hasImage } = props
  const n = options.length
  const columns = singleColumn || n <= 2 ? 1 : 2
  const rows = Math.max(1, Math.ceil(n / columns))
  return (
    <ul
      // Açılışta tahta bir kez sarsılır (DESIGN §6, cevap açılışı); azaltılmış harekette CSS kapatır.
      // Yanlış şık `d-fall` ile 1.25rem düşüp eğilir (transform yerleşime girmez): alt boşluk FitToHeight ölçümüne
      // girsin diye burada (açılışta boy değişmesin diye her durumda) ayrılır, yoksa alt sıradaki kart ve cevap veren grup alanı kabın alt kenarında kırpılır.
      className={`d-options grid list-none gap-5 p-0 pb-[2.25rem] ${props.revealed ? 'd-shake' : ''}`}
      style={{
        ...(props.rowMin !== undefined ? ({ '--d-opt-row': props.rowMin } as CSSProperties) : hasImage ? ({ '--d-opt-row': '9.5rem' } as CSSProperties) : {}),
        gridTemplateColumns: `repeat(${String(columns)}, minmax(0, 1fr))`,
        // Satır en az --d-opt-row, içerik uzunsa büyür (metin kırpılmaz); 4:3 gibi uzun ekranda taban büyür (display.css).
        gridTemplateRows: `repeat(${String(rows)}, minmax(var(--d-opt-row), auto))`,
      }}
    >
      {options.map((option, index) => (
        <OptionCard
          key={option.id}
          option={option}
          index={index}
          // 3 şıkta üçüncüsü tam genişlik (DESIGN §5.1.2).
          wide={columns === 2 && n === 3 && index === 2}
          {...props}
        />
      ))}
    </ul>
  )
}

function OptionCard({
  option,
  index,
  wide,
  locked,
  revealed,
  correctIds,
  options,
  picks,
  counts,
  totalPicks,
  lang,
  enterDelay,
  sound,
}: OptionGridProps & {
  option: DisplayOption
  index: number
  wide: boolean
}): JSX.Element {
  const { t } = useTranslation('display')
  const text = option.text.text
  const speaking = sound?.track.key === option.id
  const size = OPTION_TIER[textTier(plainText(text).length, [45, 90, 200])]
  // `correctIds` yalnız revealed iken dolu gelir; yoksa ne doğru ne yanlış işareti taşırız.
  const verdict = revealed && correctIds !== undefined ? (correctIds.includes(option.id) ? 'correct' : 'wrong') : undefined
  const chosen = picks.get(option.id) ?? []
  const count = counts[option.id] ?? 0
  // shortcut: aynı şıkkın puanı her grupta aynı sayılır; grup başına değişen puan (hız bonusu) gelirse ad başına yazılmalı.
  const points = verdict === 'correct' ? (chosen[0]?.question_delta ?? 0) : 0
  const pct = totalPicks > 0 ? Math.round((count / totalPicks) * 100) : 0

  // Doğru şıkta halka dalgası taşar: overflow yalnız orada serbest.
  const base = `relative flex flex-col px-5 py-3 ${verdict === 'correct' ? 'overflow-visible' : 'overflow-hidden'}`
  // Hareket (DESIGN §6): şıklar kart gibi dağıtılır; kilitte sırayla oturur; açılışta yanlışlar düşer, doğru şık kalkar.
  const motion = verdict === 'correct' ? 'd-rise' : verdict === 'wrong' ? 'd-fall' : locked ? 'd-settle' : 'd-deal'
  // Tören varsa soru bloğu ikinci şerit başlarken, şıklar şerit bitince dağıtılır; yoksa blok iner, şıklar 320 ms sonra.
  const delay = motion === 'd-deal' ? (enterDelay > 0 ? enterDelay : 320) + index * 90 : motion === 'd-settle' ? index * 40 : index * 60
  const surface =
    verdict === 'correct'
      ? 'bg-ok text-on-status border-[length:var(--bw-3)] border-ink shadow-(--shadow-stamp)'
      : verdict === 'wrong'
        ? 'd-hatch text-ink-muted border-[length:var(--bw-3)] border-line'
        : locked
          ? 'bg-paper-2 text-ink-muted border-[length:var(--bw-3)] border-line'
          : 'bg-paper text-ink border-[length:var(--bw-3)] border-ink shadow-(--shadow-stamp)'

  return (
    <li
      data-option-id={option.id}
      data-verdict={verdict}
      style={{
        // Doğru şıkkın gecikmesi CSS'te (yanlışlar düşmeye başladıktan sonra kalkar).
        animationDelay: verdict === 'correct' ? undefined : `${String(delay)}ms`,
        gridColumn: wide ? '1 / -1' : undefined,
        zIndex: verdict === 'correct' ? 1 : undefined,
        ...(verdict === 'correct' ? {} : ({ '--tilt': index % 2 === 0 ? '-1.5deg' : '1.5deg' } as CSSProperties)),
      }}
      className={`${motion} rounded-2 ${base} ${surface}`}
    >
      {/* Açılışta alta gelen grup adlarının yeri (3.75rem) baştan ayrılır: uzun şıkta kart açılınca büyümez. */}
      <div className={`flex flex-1 items-center gap-5 ${revealed ? 'd-make-room' : 'py-[1.875rem]'}`}>
        <span
          aria-hidden="true"
          data-opt={verdict === undefined ? String(optionPos(index)) : undefined}
          className={`d-letter relative flex h-[4.5rem] shrink-0 items-center justify-center gap-2 rounded-1 border-[length:var(--bw-2)] border-current px-3 font-mono text-d-option leading-none font-semibold ${
            verdict === undefined ? 'bg-opt text-opt-on' : ''
          }`}
        >
          {/* Açılışta şekil ve harf yerini korur, işaret üstüne gelir: kutu daralıp şık metnini sola çekmez. */}
          <span className={`flex items-center gap-2 ${verdict === undefined ? '' : 'invisible'}`}>
            <OptionShape index={index} size="2.5rem" />
            {option.label}
          </span>
          {verdict !== undefined && <span className="absolute inset-0 flex items-center justify-center">{verdict === 'correct' ? '✓' : '✕'}</span>}
        </span>
        <span className="sr-only">{option.label}</span>
        <span className={`${size} min-w-0 flex-1 leading-[1.1] ${baseWeight(options.map((o) => o.text.text).join('\n'), 'font-bold')}`} lang={option.text.locale}>
          <RichText text={text} />
        </span>
        {/* Yazılı "DOĞRU" damgası yok (DESIGN §5.1.5); ✓ + dolgu + kalkma görsel, bu metin ekran okuyucu için. */}
        {verdict === 'correct' && <span className="sr-only">{t('state.correct')}</span>}
        {/* Kilit simgesi ve sayı (en çok üç hane) aynı ayrılmış yere gelir: metnin genişliği (satır sayısı) durumdan duruma değişmez. */}
        <span className="flex min-w-[4.5rem] shrink-0 justify-end">
          {speaking ? <SoundWave /> : locked && <LockIcon />}
          {revealed && (
            <span className="font-mono text-d-meta font-semibold tabular-nums" aria-label={t('reveal.count', { count })}>
              {formatNumber(count, lang)}
            </span>
          )}
        </span>
      </div>
      {speaking && !revealed && <SoundProgress now={sound} className="absolute inset-x-0 bottom-0 h-[0.5rem]" />}
      {verdict === 'correct' && (
        <svg aria-hidden="true" viewBox="0 0 860 180" preserveAspectRatio="none" className="d-mark" focusable="false">
          <path pathLength={1} d="M90 9C300 2 640 3 800 7c40 2 54 20 55 76 1 62-6 88-48 91-240 7-520 6-756 2C8 173 3 150 4 92 5 30 14 10 62 7 200 0 420 4 560 12" />
        </svg>
      )}
      {points !== 0 && (
        <span className="d-chip-in absolute -top-[2rem] right-5 rounded-1 border-[length:var(--bw-3)] border-ink bg-paper px-3 font-mono text-d-meta leading-[2.75rem] font-semibold text-ok">
          {t('reveal.points', { delta: formatDelta(points, lang) })}
        </span>
      )}
      {revealed && (
        <div className="flex min-h-[3.75rem] shrink-0 flex-wrap items-center gap-2">
          <span
            aria-hidden="true"
            className="absolute bottom-0 left-0 h-[0.5rem] rounded-bl-2 bg-current opacity-40"
            style={{ width: `${String(pct)}%` }}
          />
          {/* Gruplar ya da adları değişince sığan ad sayısı baştan ölçülür. */}
          {chosen.length > 0 && <PickedNames key={chosen.map((team) => team.id + team.name.text).join()} teams={chosen} />}
        </div>
      )}
    </li>
  )
}

function LockIcon(): JSX.Element {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[2.5rem] shrink-0" focusable="false">
      <rect x="5" y="11" width="14" height="10" fill="currentColor" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" strokeWidth="2.5" />
    </svg>
  )
}

const MAX_GUESSES = 6

/** Değer tahmini reveal'ı: doğru değer ve en yakın tahminler (kalanlar "+N"); puan alanlar işaretli. */
function NumericReveal({ correct, teams, lang }: { correct: number | undefined; teams: readonly DisplayTeam[]; lang: string }): JSX.Element | null {
  const { t } = useTranslation('display')
  if (correct === undefined) return null
  const guesses = teams
    .filter((team): team is DisplayTeam & { value: number } => team.value !== undefined)
    .sort((a, b) => Math.abs(a.value - correct) - Math.abs(b.value - correct) || a.number - b.number)
  return (
    <section className="flex min-h-0 flex-1 flex-col gap-4" data-testid="numeric-reveal">
      <p className="font-mono text-d-meta font-semibold text-ink-muted">{t('numeric.correct')}</p>
      <p className="text-[6rem] leading-none font-extrabold tabular-nums">{formatDecimal(correct, lang)}</p>
      <ol className="flex list-none flex-wrap gap-3 p-0" aria-label={t('numeric.guesses')}>
        {guesses.slice(0, MAX_GUESSES).map((team) => {
          const won = team.correct ?? (team.question_delta ?? 0) > 0
          return (
            <li
              key={team.id}
              data-verdict={won ? 'correct' : undefined}
              className={`flex items-center gap-2 rounded-1 px-3 py-2 ${won ? 'bg-ok text-on-status' : 'bg-paper-2 text-ink'}`}
            >
              <span className="inline-flex items-center rounded-1 bg-paper p-1">
                <TeamMark team={team} size="2.25rem" />
              </span>
              <span className="text-d-meta font-semibold" lang={team.name.locale}>
                {team.name.text}
              </span>
              <span className="font-mono text-d-meta font-bold tabular-nums">{formatDecimal(team.value, lang)}</span>
              {won && team.question_delta !== undefined && (
                <span className="d-chip-in font-mono text-d-meta font-semibold">
                  {t('reveal.points', { delta: formatDelta(team.question_delta, lang) })}
                </span>
              )}
            </li>
          )
        })}
        {guesses.length > MAX_GUESSES && (
          <li className="flex items-center px-2 text-d-meta font-semibold text-ink-muted tabular-nums">+{guesses.length - MAX_GUESSES}</li>
        )}
      </ol>
    </section>
  )
}

interface SmallRingProps {
  status: string
  closing: boolean
  stamp: LockStamp | null
  sqId: string
  remainingMs: number | null
  timeLimitMs: number | null
  receivedAt: number
}

/** Yarı boy süre halkası + durum çipleri (pasajlı soru ve alt yerleşimli medya: yer medyaya/pasaja kalır). */
function SmallRing({ status, closing, stamp, sqId, remainingMs, timeLimitMs, receivedAt }: SmallRingProps): JSX.Element {
  return (
    <div className="flex shrink-0 items-center gap-6">
      <div className="origin-top-left scale-[0.5]" style={{ width: '10rem', height: '10rem' }}>
        <TimerRing status={status} sqId={sqId} remainingMs={remainingMs} timeLimitMs={timeLimitMs} receivedAt={receivedAt} />
      </div>
      {/* Sabit genişlik: yazı değişince yanındaki soru kutusu daralmaz. */}
      <div className="w-[17rem]">
        <StatusChips status={status} closing={closing} stamp={stamp} />
      </div>
    </div>
  )
}
