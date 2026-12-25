// E2E ortak ayarları. Sırlar yok: DB parolası yalnızca docker-compose test-db profilinin yerel yer tutucusudur,
// JWT_SECRET yalnızca bu test API'sine özel yerel geliştirme yer tutucusudur.
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const API_PORT = process.env.E2E_API_PORT ?? '18080'
export const WEB_PORT = process.env.E2E_WEB_PORT ?? '15173'
export const BASE_URL = `http://127.0.0.1:${WEB_PORT}`
export const TEST_DATABASE_URL = process.env.E2E_DATABASE_URL ?? 'postgres://sorla:sorla_test@localhost:55432/sorla_test?sslmode=disable'
export const TEST_JWT_SECRET = 'e2e-local-dev-placeholder-secret-0123456789'

export const API_ENV = {
  DATABASE_URL: TEST_DATABASE_URL,
  APP_ENV: 'development',
  JWT_SECRET: TEST_JWT_SECRET,
  PORT: API_PORT,
  // Bilet ve katılım adreslerinin kökü: vite adresi (aksi halde API'nin kendi adresi kullanılır).
  PUBLIC_ORIGIN: process.env.E2E_PUBLIC_ORIGIN ?? BASE_URL,
  // Ayrı yükleme kökü: API açılışındaki yetim temizliği test DB'sine göre çalışır; geliştirme
  // klasörünü (backend/uploads) kullanırsa geliştirme medyasını siler.
  UPLOAD_DIR: join(tmpdir(), 'sorla-e2e-uploads'),
}

// Yalnızca bu test veritabanındaki yerel yönetici (stüdyo taramaları için); gerçek bir hesap değildir.
export const E2E_ADMIN_EMAIL = 'e2e-admin@example.test'
export const E2E_ADMIN_PASSWORD = 'e2e-local-admin-pass-0123'
