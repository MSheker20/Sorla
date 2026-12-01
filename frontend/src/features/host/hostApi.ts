import { apiRequest, newRequestId } from '@/api/client'
import type { HostAnswerResponse } from '@/api/types'

/** Host cevap düzeltmesi (override; PC §4.7, §8.9). `revealed` öncesi, neden zorunlu. */
export function hostOverrideAnswer(
  sessionId: string,
  input: { sqId: string; teamId: string; optionId: string; reason: string },
  requestId: string = newRequestId(),
): Promise<HostAnswerResponse> {
  return apiRequest<HostAnswerResponse>(
    `/host/game/${encodeURIComponent(sessionId)}/answers/${encodeURIComponent(input.teamId)}`,
    {
      method: 'PUT',
      auth: 'host',
      body: { sq_id: input.sqId, option_id: input.optionId, reason: input.reason, request_id: requestId },
    },
  )
}

/** Host sorgu anahtarları (CODING_RULES 7.3). */
export const hostKeys = {
  publicInfo: (competitionId: string) => ['host', 'public', competitionId] as const,
  scoreEvents: (sessionId: string, rev: number) => ['host', 'score-events', sessionId, rev] as const,
}
