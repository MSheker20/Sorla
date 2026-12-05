import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { API_ENV, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'

const backendDir = fileURLToPath(new URL('../../backend/', import.meta.url))

/** Tek yönetici hesabını test veritabanına kurar (cmd/seed idempotenttir). Demo quiz'e testler dokunmaz. */
export function seedAdmin(): void {
  execFileSync('go', ['run', './cmd/seed', '--teams', '2', '--questions', '2'], {
    cwd: backendDir,
    env: { ...process.env, ...API_ENV, SEED_ADMIN_EMAIL: E2E_ADMIN_EMAIL, SEED_ADMIN_PASSWORD: E2E_ADMIN_PASSWORD },
    stdio: 'pipe',
  })
}
