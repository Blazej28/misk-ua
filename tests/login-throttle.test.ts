import { describe, it, expect, vi, beforeEach } from 'vitest'

// Fałszywa tabela auth_login_failures
type Row = { email_hash: string; ip_hash: string; created_at: string }
let rows: Row[] = []
let failDb = false

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: () => {
      const filters: ((r: Row) => boolean)[] = []
      let mode: 'select' | 'delete' = 'select'
      const q = {
        select: () => q,
        delete: () => ((mode = 'delete'), q),
        insert: async (r: Omit<Row, 'created_at'>) => {
          if (failDb) return { error: { message: 'relation does not exist' } }
          rows.push({ ...r, created_at: new Date().toISOString() })
          return { error: null }
        },
        eq: (k: keyof Row, v: string) => (filters.push(r => r[k] === v), q),
        gte: (k: keyof Row, v: string) => (filters.push(r => r[k] >= v), q),
        lt: (k: keyof Row, v: string) => (filters.push(r => r[k] < v), q),
        then: (res: (v: unknown) => void) => {
          if (failDb) return res({ count: null, error: { message: 'relation does not exist' } })
          const hit = rows.filter(r => filters.every(f => f(r)))
          if (mode === 'delete') rows = rows.filter(r => !hit.includes(r))
          res({ count: hit.length, error: null })
        },
      }
      return q
    },
  }),
}))

import {
  EMAIL_GLOBAL_MAX,
  EMAIL_MAX,
  IP_MAX,
  clearLoginFailures,
  loginBlocked,
  recordLoginFailure,
} from '@/lib/auth/login-throttle'
import { isSafeInlineType } from '@/lib/storage/safe-inline'

beforeEach(() => {
  rows = []
  failDb = false
})

describe('limit nieudanych logowań w bazie', () => {
  it('obcy z jednego adresu blokuje tylko siebie, nie właściciela konta (D1-04)', async () => {
    for (let i = 0; i < EMAIL_MAX; i++) await recordLoginFailure('Jan@Firma.pl', '6.6.6.6')
    expect(await loginBlocked('jan@firma.pl', '6.6.6.6')).toBe(true)
    expect(await loginBlocked('jan@firma.pl', '10.9.9.9')).toBe(false)
  })

  it('blokuje konto po EMAIL_GLOBAL_MAX próbach z wielu adresów IP', async () => {
    for (let i = 0; i < EMAIL_GLOBAL_MAX; i++) await recordLoginFailure('Jan@Firma.pl', `10.0.${i >> 8}.${i & 255}`)
    expect(await loginBlocked('jan@firma.pl', '10.9.9.9')).toBe(true)
    expect(await loginBlocked('inna@firma.pl', '10.9.9.9')).toBe(false)
  })

  it('blokuje adres IP zgadujący wiele kont', async () => {
    for (let i = 0; i < IP_MAX; i++) await recordLoginFailure(`osoba${i}@firma.pl`, '1.2.3.4')
    expect(await loginBlocked('nowa@firma.pl', '1.2.3.4')).toBe(true)
    expect(await loginBlocked('nowa@firma.pl', '5.6.7.8')).toBe(false)
  })

  it('udane logowanie zeruje licznik konta', async () => {
    for (let i = 0; i < EMAIL_MAX; i++) await recordLoginFailure('jan@firma.pl', '1.1.1.1')
    await clearLoginFailures('jan@firma.pl')
    expect(await loginBlocked('jan@firma.pl', '1.1.1.1')).toBe(false)
  })

  it('nie zapisuje e-maila ani IP wprost', async () => {
    await recordLoginFailure('jan@firma.pl', '1.2.3.4')
    expect(JSON.stringify(rows)).not.toContain('jan@firma.pl')
    expect(JSON.stringify(rows)).not.toContain('1.2.3.4')
  })

  it('bez tabeli (przed migracją) nie blokuje logowania', async () => {
    failDb = true
    await recordLoginFailure('jan@firma.pl', '1.2.3.4')
    expect(await loginBlocked('jan@firma.pl', '1.2.3.4')).toBe(false)
  })
})

describe('pliki pokazywane w przeglądarce (/api/files)', () => {
  it('zdjęcia i PDF tak, SVG/HTML/XML nie', () => {
    for (const t of ['image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'IMAGE/JPEG; charset=binary'])
      expect(isSafeInlineType(t)).toBe(true)
    for (const t of [
      'image/svg+xml',
      'text/html',
      'application/xhtml+xml',
      'text/xml',
      'application/octet-stream',
      'text/javascript',
    ])
      expect(isSafeInlineType(t)).toBe(false)
  })
})
