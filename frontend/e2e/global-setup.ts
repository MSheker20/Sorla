import { seedCompetition } from './seed-competition.ts'

/** İlk demo yarışma; değerler yalnız süreç ortamında tutulur (full-flow bunu kullanır). */
export default function globalSetup(): void {
  const { competitionId, pin, codes } = seedCompetition()
  process.env.E2E_COMPETITION_ID = competitionId
  process.env.E2E_PIN = pin
  process.env.E2E_CODES = JSON.stringify(codes)
}
