import { execFileSync } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { fileURLToPath } from 'node:url'

import { API_ENV, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'

const backendDir = fileURLToPath(new URL('../../backend/', import.meta.url))

/** Tekrarsız, ardışık olmayan 6 haneli rastgele PIN (zayıf PIN reddine takılmaz). Dosyaya yazılmaz. */
function randomPin(): string {
  for (;;) {
    const pin = String(randomInt(100000, 999999))
    if (new Set(pin).size >= 5 && !/(\d)\1\1/.test(pin)) return pin
  }
}

export interface SeedInfo {
  competitionId: string
  pin: string
  codes: string[]
}

/** Demo yarışmayı 2 grup / 2 soruyla kurar, çıktıdan id ve grup kodlarını okur. Her çağrı yeni bir yarışma üretir. */
export function seedCompetition(): SeedInfo {
  let out = ''
  let pin = ''
  for (let i = 0; i < 5 && out === ''; i++) {
    pin = randomPin()
    try {
      out = execFileSync('go', ['run', './cmd/seed', '--teams', '2', '--questions', '2', '--pin', pin], {
        cwd: backendDir,
        env: { ...process.env, ...API_ENV, SEED_ADMIN_EMAIL: E2E_ADMIN_EMAIL, SEED_ADMIN_PASSWORD: E2E_ADMIN_PASSWORD },
        encoding: 'utf8',
      })
    } catch (err) {
      if (i === 4) throw err
    }
  }
  const id = /\(id ([0-9a-f-]{36})/.exec(out)?.[1]
  const codes = [...out.matchAll(/^\s+\d+\s+([0-9A-Z]{4}-[0-9A-Z]{4})\s/gm)].map((m) => (m[1] as string).replace('-', ''))
  if (id === undefined || codes.length < 2) throw new Error('seed çıktısı ayrıştırılamadı')
  return { competitionId: id, pin, codes }
}
