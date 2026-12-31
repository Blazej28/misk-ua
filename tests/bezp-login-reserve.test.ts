import { describe, it, expect, vi, beforeEach } from 'vitest'

// równoległe próby logowania nie omijają limitu (rezerwacja próby przed sprawdzeniem hasła).
// Tabela auth_login_failures w pamięci z opóźnieniem jak sieć do bazy, żeby zapytania się przeplatały.
type Row = { id: number; email_hash: string; ip_hash: string; created_at: string }
let rows: Row[] = []
let seq = 0
const tick = () => new Promise(r => setTimeout(r, Math.random() * 6))

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: () => {
      const filters: ((r: Row) => boolean)[] = []
      let mode: 'select' | 'delete' | 'insert' = 'select'
      let inserted: Row | null = null
      const q = {
        select: () => q,
        single: () => q,
        delete: () => ((mode = 'delete'), q),
        insert: (r: Omit<Row, 'id' | 'created_at'>) => {
          mode = 'insert'
          inserted = { ...r, id: ++seq, created_at: new Date().toISOString() }
          return q
        },
        eq: (k: keyof Row, v: unknown) => (filters.push(r => r[k] === v), q),
        gte: (k: keyof Row, v: string) => (filters.push(r => r[k] >= v), q),
        lt: (k: keyof Row, v: string) => (filters.push(r => r[k] < v), q),
        then: (res: (v: unknown) => void) =>
          tick().then(() => {
            if (mode === 'insert' && inserted) {
              rows.push(inserted)
              return res({ data: { id: inserted.id }, error: null })
            }
            const hit = rows.filter(r => filters.every(f => f(r)))
            if (mode === 'delete') rows = rows.filter(r => !hit.includes(r))
            res({ count: hit.length, data: hit, error: null })
          }),
      }
      return q
    },
  }),
}))

import { EMAIL_MAX, releaseLoginAttempt, reserveLoginAttempt } from '@/lib/auth/login-throttle'

beforeEach(() => {
  rows = []
  seq = 0
})

describe('rezerwacja próby logowania', () => {
  it('30 równoległych prób na jedno konto z jednego IP: przechodzi najwyżej EMAIL_MAX', async () => {
    const results = await Promise.all(
      Array.from({ length: 30 }, () => reserveLoginAttempt('ofiara@example.com', '203.0.113.7')),
    )
    const passed = results.filter(r => !r.blocked).length
    expect(passed).toBeLessThanOrEqual(EMAIL_MAX)
    // (przy pełnym przeplocie wszystkie widzą 30 wpisów i są blokowane – bezpieczniej niż przepuścić)
    // zablokowane próby nie zostawiają wpisów – zostają tylko przepuszczone (jako nieudane, gdy hasło złe)
    expect(rows.length).toBe(passed)
  })

  it('pierwsze EMAIL_MAX prób po kolei przechodzi, następna jest blokowana', async () => {
    for (let i = 0; i < EMAIL_MAX; i++)
      expect((await reserveLoginAttempt('jan@firma.pl', '1.2.3.4')).blocked).toBe(false)
    expect((await reserveLoginAttempt('jan@firma.pl', '1.2.3.4')).blocked).toBe(true)
    // inny adres IP tego konta nadal może się logować (właściciel nie jest blokowany przez obcego)
    expect((await reserveLoginAttempt('jan@firma.pl', '10.0.0.1')).blocked).toBe(false)
  })

  it('zwolniona rezerwacja (np. brak kodu 2FA) nie liczy się jako nieudana próba', async () => {
    for (let i = 0; i < EMAIL_MAX + 5; i++) {
      const r = await reserveLoginAttempt('anna@firma.pl', '1.2.3.4')
      expect(r.blocked).toBe(false)
      await releaseLoginAttempt(r.id)
    }
    expect(rows.length).toBe(0)
  })
})
