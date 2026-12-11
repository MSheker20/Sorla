import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useRef, useState } from 'react'

import { isApiError, newRequestId, postPlayAnswer, type AnswerChoice } from '@/api/client'
import { liveKeys } from '@/api/queryKeys'
import type { PlayAnswerResponse, Uuid } from '@/api/types'

export const MAX_NETWORK_RETRIES = 3
export const RETRY_DELAY_MS = 1_000

export interface AnswerSubmit {
  /** Bu soru için bu cihazda kabul edilen cevap (sunucu durumu gelene dek). */
  accepted: { sqId: Uuid; optionId: Uuid | null; value: number | null; acceptedAt: string } | null
  /** Gönderilen/uçuştaki şık. */
  pendingOptionId: Uuid | null
  sending: boolean
  /** `errorCode`/`other_device` hangi soruya ait; başka soruda yok sayılmalı. */
  forSqId: Uuid | null
  /** Son reddin hata kodu (`already_answered` hariç; o durumda sunucu cevabı gösterilir). */
  errorCode: string | null
  /** 409 already_answered: cevap başka cihazdan alındı. */
  other_device: boolean
  /** Şık kimliği ya da (değer tahmininde) sayı. */
  submit: (sqId: Uuid, choice: AnswerChoice) => void
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Cevap gönderimi (PC §4.7, DESIGN §5.3): çift dokunma tek istek; ağ hatasında aynı `request_id` ile
 * en çok 3 kez, 1 sn arayla otomatik tekrar; ret kodları arayüze iletilir ve kesin durum sunucudan çekilir.
 * Geri alma/değiştirme yoktur.
 */
export function useAnswerSubmit(): AnswerSubmit {
  const queryClient = useQueryClient()
  const inFlight = useRef(false)
  const [accepted, setAccepted] = useState<AnswerSubmit['accepted']>(null)
  const [pending, setPending] = useState<AnswerChoice | null>(null)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [other_device, setOtherDevice] = useState(false)
  const [forSqId, setForSqId] = useState<Uuid | null>(null)

  const refetch = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: liveKeys.playAll() })
  }, [queryClient])

  const submit = useCallback(
    (sqId: Uuid, choice: AnswerChoice) => {
      if (inFlight.current) return
      inFlight.current = true
      setPending(choice)
      setForSqId(sqId)
      setErrorCode(null)
      setOtherDevice(false)
      const requestId = newRequestId()
      const run = async (): Promise<void> => {
        for (let attempt = 0; ; attempt++) {
          try {
            const res: PlayAnswerResponse = await postPlayAnswer(sqId, choice, requestId)
            setAccepted({
              sqId,
              optionId: res.option_id ?? null,
              value: res.value ?? null,
              acceptedAt: res.accepted_at,
            })
            if (typeof navigator.vibrate === 'function') navigator.vibrate(20)
            refetch()
            return
          } catch (err) {
            if (isApiError(err) && err.status === 0 && attempt < MAX_NETWORK_RETRIES) {
              await wait(RETRY_DELAY_MS)
              continue
            }
            const code = isApiError(err) ? err.code : 'unknown'
            if (code === 'already_answered') {
              setOtherDevice(true)
              // 409 yanıtı grubun kendi cevabını taşır; durum yenilenene dek onu göster.
              const own = isApiError(err) ? err.details?.option_id : undefined
              const ownValue = isApiError(err) ? err.details?.value : undefined
              if (typeof own === 'string' && own !== '') setAccepted({ sqId, optionId: own, value: null, acceptedAt: '' })
              else if (typeof ownValue === 'number') setAccepted({ sqId, optionId: null, value: ownValue, acceptedAt: '' })
            } else {
              setErrorCode(code)
            }
            // Kesin durum her zaman sunucudan (cevap kabul edilmiş olabilir ya da soru değişmiş olabilir).
            refetch()
            return
          }
        }
      }
      void run().finally(() => {
        inFlight.current = false
        setPending(null)
      })
    },
    [refetch],
  )

  return {
    accepted,
    pendingOptionId: typeof pending === 'string' ? pending : null,
    sending: pending !== null,
    forSqId,
    errorCode,
    other_device,
    submit,
  }
}
