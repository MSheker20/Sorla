import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { ActionDialog } from './ActionDialog'
import { reasonInput, type ReasonDraft } from './explore'
import { reportQuiz } from './exploreApi'
import { ReasonFields } from './ReasonFields'
import { useToast } from './toastContext'
import { helpCls } from './ui'

/** Keşfet'teki quizi bildirir; aynı quizi yeniden bildirmek ilk bildirimi değiştirmez. */
export function ReportDialog({ quizId, onClose }: { quizId: string; onClose: () => void }): JSX.Element {
  const { t } = useTranslation('studio')
  const notify = useToast()
  const [draft, setDraft] = useState<ReasonDraft>({ reason: null, note: '' })
  const input = reasonInput(draft)
  return (
    <ActionDialog
      title={t('explore.report.title')}
      submitLabel={t('explore.report.button')}
      disabled={input === null}
      onClose={onClose}
      onSubmit={async () => {
        if (input === null) return
        await reportQuiz(quizId, input)
        notify(t('explore.report.done'))
        onClose()
      }}
    >
      <ReasonFields legend={t('explore.report.why')} value={draft} onChange={setDraft} />
      <p className={helpCls}>{t('explore.report.private')}</p>
    </ActionDialog>
  )
}
