import { describe, expect, it } from 'vitest'
import { reserveMiskaQuestion } from '@/lib/si-msk/reserve'

// Przegląd architektury F-06: limit dzienny MiSKi rezerwowany jedną funkcją w bazie.
function db(rpc: { data: unknown; error: unknown }) {
  return { rpc: async () => rpc } as never
}
const o = { companyId: 'c1', userId: 'u1', role: 'owner', model: 'm', channel: 'app' as const }

describe('reserveMiskaQuestion', () => {
  it('zwraca id zarezerwowanego pytania', async () => {
    const r = await reserveMiskaQuestion(
      db({ data: [{ usage_id: 'x', user_used: 1, company_used: 2 }], error: null }),
      o,
    )
    expect(r).toEqual({ ok: true, id: 'x' })
  })
  it('rozróżnia limit osoby i firmy', async () => {
    const user = await reserveMiskaQuestion(
      db({ data: [{ usage_id: null, user_used: 999, company_used: 1 }], error: null }),
      o,
    )
    expect(user).toEqual({ ok: false, reason: 'user' })
    const company = await reserveMiskaQuestion(
      db({ data: [{ usage_id: null, user_used: 0, company_used: 999 }], error: null }),
      o,
    )
    expect(company).toEqual({ ok: false, reason: 'company' })
  })
  it('inny błąd bazy nie wpuszcza pytania', async () => {
    const r = await reserveMiskaQuestion(db({ data: null, error: { code: '57014', message: 'timeout' } }), o)
    expect(r).toEqual({ ok: false, reason: 'db' })
  })
})
