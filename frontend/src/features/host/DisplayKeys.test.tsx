import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as client from '@/api/client'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { DisplayKeys } from './DisplayKeys'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, listDisplayKeys: vi.fn(), createDisplayKey: vi.fn(), revokeDisplayKey: vi.fn() }
})
const api = vi.mocked(client)

const existing = { id: 'k1', label: 'Projektör', created_at: '2026-12-01T10:00:00Z', last_seen_at: null }

function setup(): void {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={qc}>
        <DisplayKeys />
      </QueryClientProvider>
    </I18nextProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  api.listDisplayKeys.mockResolvedValue([existing])
})
afterEach(() => {
  localStorage.clear()
})

describe('DisplayKeys', () => {
  it('anahtar oluşturur, adresi bir kez gösterir ve storage/log yazmaz', async () => {
    api.createDisplayKey.mockResolvedValue({ id: 'k2', key: 'sdk_secret123', display_url: 'ignored' })
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
    setup()
    expect(await screen.findByText('Projektör')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Etiket (isteğe bağlı)'), 'Salon')
    await user.click(screen.getByRole('button', { name: 'Yeni anahtar oluştur' }))

    const url = `${window.location.origin}/display#k=sdk_secret123`
    expect(await screen.findByDisplayValue(url)).toBeInTheDocument()
    expect(api.createDisplayKey).toHaveBeenCalledWith('Salon')
    expect(screen.getByText(/bir daha gösterilmez/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Yeni sekmede aç' })).toHaveAttribute('href', url)
    expect(JSON.stringify(Object.entries(localStorage))).not.toContain('sdk_secret123')
    expect(JSON.stringify(Object.entries(sessionStorage))).not.toContain('sdk_secret123')

    await user.click(screen.getByRole('button', { name: 'Kopyala' }))
    expect(writeText).toHaveBeenCalledWith(url)
    expect(await screen.findByText('Adres panoya kopyalandı.')).toBeInTheDocument()

    // Gizlenince adres bir daha gösterilmez.
    await user.click(screen.getByRole('button', { name: 'Adresi gizle' }))
    expect(screen.queryByDisplayValue(url)).toBeNull()
    expect(document.body.textContent).not.toContain('sdk_secret123')
  })

  it('oluşturma hatasını errors.* ile çevirir', async () => {
    api.createDisplayKey.mockRejectedValue(new client.ApiError('display_key_limit', 409))
    const user = userEvent.setup()
    setup()
    await user.click(await screen.findByRole('button', { name: 'Yeni anahtar oluştur' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ekran anahtarı sınırına ulaşıldı.')
  })

  it('iptal onay ister; vazgeçince çağrı yapılmaz, onayda tek çağrı yapılır', async () => {
    api.revokeDisplayKey.mockResolvedValue({})
    const user = userEvent.setup()
    setup()
    await user.click(await screen.findByRole('button', { name: 'İptal et' }))
    expect(api.revokeDisplayKey).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Vazgeç' }))
    expect(screen.getByRole('button', { name: 'İptal et' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'İptal et' }))
    await user.dblClick(screen.getByRole('button', { name: 'Evet, iptal et' }))
    await waitFor(() => {
      expect(api.revokeDisplayKey).toHaveBeenCalledTimes(1)
    })
    expect(api.revokeDisplayKey).toHaveBeenCalledWith('k1')
  })
})
