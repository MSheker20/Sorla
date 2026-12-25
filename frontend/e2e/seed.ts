import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { API_ENV, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'

const backendDir = fileURLToPath(new URL('../../backend/', import.meta.url))

/** Yönetici hesabını test veritabanına kurar ve site sahibi yapar (cmd/seed idempotenttir). Demo quiz'e testler dokunmaz. */
export function seedAdmin(): void {
  const seed = (...args: string[]): void => {
    execFileSync('go', ['run', './cmd/seed', ...args], {
      cwd: backendDir,
      env: { ...process.env, ...API_ENV, SEED_ADMIN_EMAIL: E2E_ADMIN_EMAIL, SEED_ADMIN_PASSWORD: E2E_ADMIN_PASSWORD },
      stdio: 'pipe',
    })
  }
  seed('--teams', '2', '--questions', '2')
  seed('account', 'set-owner', '--email', E2E_ADMIN_EMAIL)
}
