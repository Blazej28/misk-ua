import { describe, expect, it, vi } from 'vitest'

// Demo do przeklikania: z sesji demo nic nie łączy się z KSeF ani z bankiem (logowanie, tokeny, certyfikaty, pobieranie).
// Blokada siedzi w klientach HTTP (lib/ksef/http.ts, lib/enable-banking/client.ts), więc działa pod każdą trasą.

const demo = vi.hoisted(() => ({ request: true }))
vi.mock('@/lib/demo/guard', () => ({ isDemoRequest: async () => demo.request }))
const fetchSpy = vi.hoisted(() => vi.fn())
vi.stubGlobal('fetch', fetchSpy)

import { ksefHttp } from '@/lib/ksef/http'
import { eb } from '@/lib/enable-banking/client'
import { demoBlockedApi } from '@/lib/demo/api-block'
import { DEMO_KSEF_BANK_MESSAGE } from '@/lib/demo/kinds'

describe('KSeF i bank w demo', () => {
  it('klient KSeF odmawia z sesji demo, zanim cokolwiek wyśle', async () => {
    const adapter = vi.fn()
    await expect(ksefHttp.post('https://api.ksef.mf.gov.pl/v2/auth/challenge', {}, { adapter })).rejects.toThrow(
      DEMO_KSEF_BANK_MESSAGE,
    )
    expect(adapter).not.toHaveBeenCalled()
  })

  it('klient banku (Enable Banking) odmawia z sesji demo', async () => {
    await expect(eb.aspsps('PL')).rejects.toThrow(DEMO_KSEF_BANK_MESSAGE)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('trasy KSeF i banku są zablokowane w demo', () => {
    for (const [m, p] of [
      ['POST', '/api/ksef/credentials'],
      ['DELETE', '/api/ksef/credentials'],
      ['POST', '/api/ksef/permissions'],
      ['POST', '/api/ksef/auth/connect'],
      ['POST', '/api/ksef/auth/generate-link'],
      ['POST', '/api/ksef/inbox/sync'],
      ['POST', '/api/invoicing/ksef/send'],
      ['POST', '/api/invoicing/invoices/abc/ksef-status'],
      ['POST', '/api/enable-banking/connect'],
      ['POST', '/api/konto-prywatne/bank'],
      ['DELETE', '/api/konto-prywatne/bank/abc'],
    ])
      expect(demoBlockedApi(m, p), `${m} ${p}`).toBe(true)
    // przeglądanie danych demo działa
    expect(demoBlockedApi('GET', '/api/ksef/invoices')).toBe(false)
    expect(demoBlockedApi('GET', '/api/ksef/credentials')).toBe(false)
  })
})
