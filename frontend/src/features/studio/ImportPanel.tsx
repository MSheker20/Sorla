import { useId, useRef, useState, type ChangeEvent, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { ImportErrorRow, ImportReport } from '@/api/types'

import { errorText } from './errorText'
import { checkImportFile, IMPORT_MAX_BYTES } from './importLogic'
import { btnPrimary, btnSecondary, errorCls, helpCls, inputCls, labelCls, panelCls } from './ui'

/** Hata raporu tablosu: (Excel'de) sayfa, satır no, sütun, çevrilmiş hata. Hücre içeriği sunucudan gelmez. */
function ErrorTable({ errors }: { errors: ImportErrorRow[] }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const sheets = errors.some((e) => e.sheet !== undefined)
  const columnText = (c: string): string => (c === '' ? t('import.col_row_level') : c)
  return (
    <div className="max-h-80 overflow-auto rounded-1 border-(length:--bw-1) border-line">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{t('import.errors_caption')}</caption>
        <thead className="sticky top-0 bg-paper-2">
          <tr>
            {sheets && (
              <th scope="col" className="px-3 py-2 font-bold">
                {t('import.col_sheet')}
              </th>
            )}
            <th scope="col" className="px-3 py-2 font-bold">
              {t('import.col_row')}
            </th>
            <th scope="col" className="px-3 py-2 font-bold">
              {t('import.col_column')}
            </th>
            <th scope="col" className="px-3 py-2 font-bold">
              {t('import.col_error')}
            </th>
          </tr>
        </thead>
        <tbody>
          {errors.map((e, i) => (
            <tr key={`${e.sheet ?? ''}:${String(e.row)}:${e.column}:${e.code}:${String(i)}`} className="border-t-(length:--bw-1) border-line">
              {sheets && <td className="px-3 py-2">{e.sheet}</td>}
              <td className="px-3 py-2 font-mono tabular-nums">{e.row === 0 ? t('import.row_file') : e.row}</td>
              <td className="px-3 py-2 font-mono">{columnText(e.column)}</td>
              <td className="px-3 py-2">{errorText(i18n, e.code)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

interface ImportPanelProps {
  /** Metin bağlamı: `team` grup metinlerini (`import.<anahtar>_team`) kullanır; boşsa soru metinleri. */
  context?: 'team'
  template: (lang: string) => Promise<void>
  upload: (file: File, mode: 'preview' | 'commit') => Promise<ImportReport>
  onImported: () => Promise<void>
  onClose: () => void
}

/** Excel/CSV içe aktarma (soru ya da grup): dosya seç → önizle → (hata yoksa) içe aktar. */
export function ImportPanel({ context, template, upload, onImported, onClose }: ImportPanelProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const ctx = context === undefined ? {} : { context }
  const uid = useId()
  const [file, setFile] = useState<File | null>(null)
  const [fileProblem, setFileProblem] = useState<string | null>(null)
  const [report, setReport] = useState<ImportReport | null>(null)
  // Önizleme raporu "commit" reddi (422) ile gelmiş olabilir: hiçbir şey yazılmadı mesajı için ayrı tutulur.
  const [rejected, setRejected] = useState(false)
  const [done, setDone] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'preview' | 'commit' | 'template' | null>(null)
  const inFlight = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const reset = (): void => {
    setReport(null)
    setRejected(false)
    setDone(null)
    setError(null)
  }

  const onPick = (e: ChangeEvent<HTMLInputElement>): void => {
    reset()
    const f = e.target.files?.[0] ?? null
    if (f === null) {
      setFile(null)
      setFileProblem(null)
      return
    }
    const problem = checkImportFile(f)
    setFileProblem(problem === null ? null : t(`import.problem_${problem}`))
    setFile(problem === null ? f : null)
    if (problem !== null && inputRef.current) inputRef.current.value = ''
  }

  const run = async (kind: 'preview' | 'commit' | 'template'): Promise<void> => {
    if (inFlight.current) return
    if (kind !== 'template' && file === null) return
    inFlight.current = true
    setBusy(kind)
    setError(null)
    try {
      if (kind === 'template') {
        await template(i18n.language)
      } else if (file !== null) {
        if (kind === 'preview') {
          setDone(null)
          setRejected(false)
          setReport(await upload(file, 'preview'))
        } else {
          const res = await upload(file, 'commit')
          setReport(res)
          setRejected(false)
          setDone(res.imported_count ?? res.valid_count)
          await onImported()
        }
      }
    } catch (err) {
      if (isApiError(err) && err.code === 'import_invalid' && err.details !== null) {
        const d = err.details
        setReport({
          valid_count: typeof d.valid_count === 'number' ? d.valid_count : 0,
          error_count: typeof d.error_count === 'number' ? d.error_count : 0,
          errors: Array.isArray(d.errors) ? (d.errors as ImportErrorRow[]) : [],
        })
        setRejected(true)
      } else {
        setError(isApiError(err) ? err.code : 'unknown')
      }
    } finally {
      inFlight.current = false
      setBusy(null)
    }
  }

  const hasErrors = report !== null && report.error_count > 0
  const canCommit = report !== null && done === null && report.error_count === 0 && report.valid_count > 0 && !rejected
  const maxMiB = String(IMPORT_MAX_BYTES / (1024 * 1024))

  return (
    <section aria-labelledby={`${uid}-h`} className={`${panelCls} flex max-w-3xl flex-col gap-4`}>
      <h2 id={`${uid}-h`} className="text-lg font-bold">
        {t('import.title')}
      </h2>
      <p className={helpCls}>{t('import.help', { ...ctx, max: maxMiB })}</p>
      <div>
        <button
          type="button"
          className={btnSecondary}
          disabled={busy !== null}
          onClick={() => {
            void run('template')
          }}
        >
          {t('import.template')}
        </button>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor={`${uid}-file`} className={labelCls}>
          {t('import.file')}
        </label>
        <input
          ref={inputRef}
          id={`${uid}-file`}
          type="file"
          accept=".xlsx,.csv"
          className={inputCls}
          aria-invalid={fileProblem !== null}
          aria-describedby={fileProblem !== null ? `${uid}-fp` : undefined}
          disabled={busy !== null}
          onChange={onPick}
        />
        <div aria-live="assertive">
          {fileProblem !== null && (
            <p id={`${uid}-fp`} role="alert" className={errorCls}>
              {fileProblem}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className={btnSecondary}
          disabled={file === null || busy !== null}
          onClick={() => {
            void run('preview')
          }}
        >
          {busy === 'preview' ? t('import.previewing') : t('import.preview')}
        </button>
        {canCommit && (
          <button
            type="button"
            className={btnPrimary}
            disabled={busy !== null}
            onClick={() => {
              void run('commit')
            }}
          >
            {busy === 'commit' ? t('import.committing') : t('import.commit', { ...ctx, count: report.valid_count })}
          </button>
        )}
        <button type="button" className={btnSecondary} disabled={busy === 'commit'} onClick={onClose}>
          {t('import.close')}
        </button>
      </div>

      <div aria-live="assertive">
        {error !== null && (
          <p role="alert" className={errorCls}>
            {errorText(i18n, error)}
          </p>
        )}
      </div>

      <div aria-live="polite" className="flex flex-col gap-3">
        {done !== null && (
          <p role="status" className="text-sm font-semibold text-ok">
            {t('import.done', { ...ctx, count: done })}
          </p>
        )}
        {report !== null && done === null && !hasErrors && report.valid_count > 0 && (
          <p role="status" className="text-sm font-semibold">
            {t('import.preview_ok', { ...ctx, count: report.valid_count })}
          </p>
        )}
        {report !== null && done === null && !hasErrors && report.valid_count === 0 && (
          <p role="status" className="text-sm font-semibold">
            {t('import.nothing', ctx)}
          </p>
        )}
      </div>

      {report !== null && hasErrors && done === null && (
        <div className="flex flex-col gap-3">
          <p role="alert" className="text-sm font-semibold text-bad">
            {t('import.summary_errors', { count: report.error_count, valid: t('import.summary_valid', { count: report.valid_count }) })}
          </p>
          {rejected && <p className="text-sm font-semibold">{t('import.nothing_written', ctx)}</p>}
          <ErrorTable errors={report.errors} />
          {report.error_count > report.errors.length && (
            <p className={helpCls}>{t('import.limit_note', { shown: report.errors.length, count: report.error_count })}</p>
          )}
        </div>
      )}
    </section>
  )
}
