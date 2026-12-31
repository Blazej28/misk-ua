import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { decide, parseJson } from '@/lib/documents/analyze'

// dokument nie jest zatwierdzany na samo słowo modelu (np. po wstrzyknięciu tekstu)
const NIP = '5272000000'
const ai = (o: Record<string, unknown>) => parseJson(JSON.stringify({ confidence: 0.95, ...o }))!

describe('decide', () => {
  it('sprzedawca z innym NIP, choć model twierdzi, że to firma', () => {
    const r = decide(ai({ kind: 'invoice', seller_nip: '1132853869', company_role: 'seller' }), NIP, 'Alfa sp. z o.o.')
    expect(r.verification).toBe('to_verify')
  })
  it('faktura bez NIP i bez nazwy firmy', () => {
    const r = decide(ai({ kind: 'invoice', buyer_name: 'Ktoś Inny', company_role: 'buyer' }), NIP, 'Alfa sp. z o.o.')
    expect(r.verification).toBe('to_verify')
  })
  it('faktura z nazwą firmy po jej stronie dalej przechodzi', () => {
    const r = decide(
      ai({ kind: 'invoice', buyer_name: 'ALFA Spółka z o.o.', company_role: 'buyer' }),
      NIP,
      'Alfa sp. z o.o.',
    )
    expect(r.verification).toBe('ok')
  })
  it('NIP firmy na dokumencie i paragon bez nabywcy bez zmian', () => {
    expect(decide(ai({ kind: 'invoice', buyer_nip: NIP, company_role: 'buyer' }), NIP, 'Alfa').verification).toBe('ok')
    expect(decide(ai({ kind: 'receipt', company_role: 'buyer' }), NIP, 'Alfa').verification).toBe('ok')
  })
})
