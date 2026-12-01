import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type JSX, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { Competition, Team } from '@/api/types'

import {
  MAX_TEAM_NAME,
  teamCreatePayload,
  teamPatchPayload,
  teamValues,
  validateTeam,
  type Errors,
  type TeamFormValues,
} from './contentLogic'
import { UnsavedGuard } from './UnsavedChanges'
import { useDirty } from './useUnsavedChanges'
import { errorText } from './errorText'
import { IdentityPicker } from './IdentityPicker'
import { LocalizedFields } from './LocalizedFields'
import { createTeam, invalidateContent, patchTeam, studioKeys } from './studioApi'
import { btnPrimary, btnSecondary, errorCls } from './ui'

interface TeamFormProps {
  competition: Competition
  /** Yoksa yeni grup oluşturulur. */
  team?: Team
  existingCount: number
  onDone: (saved: Team) => void
  onCancel: () => void
}

/** Grup oluştur/düzenle: ad (çok dilli) ve kimlik (renk + şekil + dolgu). Logo bu parçada yoktur. */
export function TeamForm({ competition, team, existingCount, onDone, onCancel }: TeamFormProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const locales = competition.content_locales
  const def = competition.default_locale
  const [values, setValues] = useState<TeamFormValues>(() => teamValues(team, existingCount))
  const [errors, setErrors] = useState<Errors>({})
  const submitting = useRef(false)
  const { dirty } = useDirty(values)

  const save = useMutation({
    mutationFn: (v: TeamFormValues) =>
      team === undefined ? createTeam(competition.id, teamCreatePayload(v, locales)) : patchTeam(team.id, teamPatchPayload(v, locales, team)),
    onSuccess: async (saved) => {
      await invalidateContent(qc, competition.id, [studioKeys.teams(competition.id), ['studio', 'stage-teams']])
      onDone(saved)
    },
    onSettled: () => {
      submitting.current = false
    },
  })

  const submit = (e: SyntheticEvent): void => {
    e.preventDefault()
    if (submitting.current) return
    const found = validateTeam(values, locales, def)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    submitting.current = true
    save.mutate(values)
  }

  const summary =
    Object.keys(errors).length > 0
      ? t('form.error.fix_fields')
      : save.isError
        ? errorText(i18n, isApiError(save.error) ? save.error.code : 'unknown')
        : null

  return (
    <form
      noValidate
      aria-label={team === undefined ? t('team.new') : t('team.edit')}
      className="flex max-w-2xl flex-col gap-5 rounded-2 border-(length:--bw-1) border-line bg-paper-2 p-5"
      onSubmit={submit}
    >
      <UnsavedGuard dirty={dirty && !save.isSuccess} />
      <h2 className="text-lg font-bold">{team === undefined ? t('team.new') : t('team.edit')}</h2>
      <LocalizedFields
        labelKey="team.name_in"
        locales={locales}
        defaultLocale={def}
        values={values.name}
        onChange={(name) => {
          setValues((v) => ({ ...v, name }))
        }}
        max={MAX_TEAM_NAME}
        errorPrefix="name"
        errors={errors}
        required
      />
      <IdentityPicker
        allowAuto={team === undefined}
        value={values.identity}
        onChange={(identity) => {
          setValues((v) => ({ ...v, identity }))
        }}
      />
      <div aria-live="assertive">
        {summary !== null && (
          <p role="alert" className={errorCls}>
            {summary}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="submit" className={btnPrimary} disabled={save.isPending}>
          {save.isPending ? t('form.saving') : t('detail.save')}
        </button>
        <button type="button" className={btnSecondary} onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  )
}
