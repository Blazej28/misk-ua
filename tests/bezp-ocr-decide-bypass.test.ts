import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { decide, parseJson } from '@/lib/documents/analyze'

// trzy obejścia poprawki – faktura obcej firmy nie dostaje „ok” na samo słowo modelu
const NIP = '5272000000'
const COMPANY = 'Alfa Bud sp. z o.o.'
const ai = (o: Record<string, unknown>) => parseJson(JSON.stringify({ confidence: 0.95, ...o }))!

describe('decide – obejścia', () => {
  it('R1: nabywca z zagranicznym VAT ID i obcą nazwą → do sprawdzenia', () => {
    const r = decide(
      ai({ kind: 'invoice', buyer_nip: 'DE811569869', buyer_name: 'Muster GmbH', company_role: 'buyer' }),
      NIP,
      COMPANY,
    )
    expect(r.verification).toBe('to_verify')
  })
  it('R2: faktura z rolą „addressee” i obcą nazwą → do sprawdzenia', () => {
    expect(
      decide(ai({ kind: 'invoice', buyer_name: 'Ktoś Inny', company_role: 'addressee' }), NIP, COMPANY).verification,
    ).toBe('to_verify')
    expect(
      decide(ai({ kind: 'invoice', buyer_name: 'Ktoś Inny', company_role: 'policyholder' }), NIP, COMPANY).verification,
    ).toBe('to_verify')
  })
  it('R3: jednoliterowa nazwa nabywcy „A” nie jest nazwą firmy', () => {
    const r = decide(ai({ kind: 'invoice', buyer_name: 'A', company_role: 'buyer' }), NIP, COMPANY)
    expect(r.verification).toBe('to_verify')
  })
  it('zagraniczna faktura dla firmy (jej nazwa po stronie nabywcy) nadal przechodzi', () => {
    const r = decide(
      ai({ kind: 'invoice', buyer_nip: 'SK2020123456', buyer_name: 'ALFA BUD Sp. z o.o.', company_role: 'buyer' }),
      NIP,
      COMPANY,
    )
    expect(r.verification).toBe('ok')
    expect(
      decide(ai({ kind: 'invoice', buyer_name: 'Alfa Bud', company_role: 'addressee' }), NIP, COMPANY).verification,
    ).toBe('ok')
    expect(
      decide(ai({ kind: 'invoice', buyer_name: 'ABC', company_role: 'buyer' }), NIP, 'ABC sp. z o.o.').verification,
    ).toBe('ok')
  })
  it('polisa (nie faktura) z rolą ubezpieczającego bez zmian', () => {
    expect(decide(ai({ kind: 'policy', company_role: 'policyholder' }), NIP, COMPANY).verification).toBe('ok')
  })
})
