import { seedAdmin } from './seed.ts'

/** Her koşuda yalnız yönetici hesabı kurulur; quiz, grup ve oyunlar testlerde üretilir. */
export default function globalSetup(): void {
  seedAdmin()
}
