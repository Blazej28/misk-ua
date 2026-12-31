import { describe, it, expect, vi, beforeEach } from 'vitest'

// Prosta baza w pamięci: users + phone_verifications (tylko to, czego używa lib/whatsapp/phone-verify.ts)
type Row = Record<string, unknown>
const db: Record<string, Row[]> = { users: [], phone_verifications: [] }
let idSeq = 0

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = []
  let mode: 'select' | 'update' | 'delete' = 'select'
  let patch: Row = {}
  let head = false
  let lim = Infinity
  const rows = () => db[table].filter(r => filters.every(f => f(r)))
  const run = () => {
    const hit = rows().slice(0, lim)
    if (mode === 'update') hit.forEach(r => Object.assign(r, patch))
    if (mode === 'delete') db[table] = db[table].filter(r => !hit.includes(r))
    return { data: hit, count: hit.length, error: null }
  }
  const q: Record<string, unknown> = {
    select: (_c?: string, o?: { head?: boolean }) => ((head = !!o?.head), q),
    update: (p: Row) => ((mode = 'update'), (patch = p), q),
    delete: () => ((mode = 'delete'), q),
    insert: async (r: Row) => (
      db[table].push({ id: `id-${++idSeq}`, created_at: new Date().toISOString(), verified_at: null, ...r }),
      { error: null }
    ),
    eq: (k: string, v: unknown) => (filters.push(r => r[k] === v), q),
    neq: (k: string, v: unknown) => (filters.push(r => r[k] !== v), q),
    in: (k: string, v: unknown[]) => (filters.push(r => v.includes(r[k])), q),
    is: (k: string, v: unknown) => (filters.push(r => (r[k] ?? null) === v), q),
    gt: (k: string, v: string) => (filters.push(r => String(r[k]) > v), q),
    gte: (k: string, v: string) => (filters.push(r => String(r[k]) >= v), q),
    order: () => q,
    limit: (n: number) => ((lim = n), q),
    maybeSingle: async () => {
      const r = run()
      return { data: r.data[0] ?? null, error: null }
    },
    then: (res: (v: unknown) => void) => {
      const r = run()
      res(head ? { count: r.count, error: null } : r)
    },
  }
  return q
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: (t: string) => query(t) }) }))
vi.mock('@/lib/whatsapp/meta', () => ({ metaConfigured: () => true }))

import {
  confirmPhoneFromWhatsApp,
  parsePhoneCode,
  startPhoneVerification,
  pendingPhoneFor,
} from '@/lib/whatsapp/phone-verify'
import { isWeakPassword, randomTemporaryPassword } from '@/lib/auth/weak-password'
import { sessionNotRevoked } from '@/lib/auth/session-token'

beforeEach(() => {
  db.users = [
    { id: 'u-anna', name: 'Anna', role: 'client', phone: null },
    { id: 'u-jan', name: 'Jan', role: 'client', phone: '+380600111222' },
  ]
  db.phone_verifications = []
})

describe('numer WhatsApp potwierdzany kodem z telefonu', () => {
  it('rozpoznaje kod w wiadomości', () => {
    expect(parsePhoneCode('KOD 123456')).toBe('123456')
    expect(parsePhoneCode(' kod: 654321 ')).toBe('654321')
    expect(parsePhoneCode('код 111222')).toBe('111222')
    expect(parsePhoneCode('123456')).toBe('123456')
    expect(parsePhoneCode('faktura 123456 zapłacona')).toBeNull()
    expect(parsePhoneCode('KOD 12345')).toBeNull()
  })

  it('numer trafia do konta dopiero po kodzie z TEGO telefonu', async () => {
    const r = await startPhoneVerification('u-anna', '600 333 444', 'u-anna')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(db.users[0].phone).toBeNull()
    expect(r.pending.message).toBe(`КОД ${r.pending.code}`)
    // Kod z innego telefonu nic nie robi
    expect(await confirmPhoneFromWhatsApp('+380600999888', r.pending.message)).toBeNull()
    expect(db.users[0].phone).toBeNull()
    // Zły kod z właściwego telefonu – też nic
    const wrong = r.pending.code === '999999' ? '999998' : '999999'
    expect(await confirmPhoneFromWhatsApp('+380600333444', `KOD ${wrong}`)).toBeNull()
    // Właściwy kod z właściwego telefonu
    const reply = await confirmPhoneFromWhatsApp('whatsapp:+380600333444', r.pending.message)
    expect(reply).toContain('Номер підтверджено')
    expect(db.users[0].phone).toBe('+380600333444')
    expect(await pendingPhoneFor('u-anna')).toBeNull()
  })

  it('nie da się zgłosić numeru zajętego przez inne konto', async () => {
    const r = await startPhoneVerification('u-anna', '+380600111222', 'u-anna')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.status).toBe(409)
  })

  it('nowa prośba zastępuje poprzednią', async () => {
    await startPhoneVerification('u-anna', '600333444', 'u-anna')
    const second = await startPhoneVerification('u-anna', '600555666', 'u-anna')
    expect(db.phone_verifications).toHaveLength(1)
    if (second.ok) expect((await pendingPhoneFor('u-anna'))?.phone).toBe('+380600555666')
  })
})

describe('hasła i sesje', () => {
  it('blokuje zbyt proste hasła', () => {
    expect(isWeakPassword('12345678')).toBe(true)
    expect(isWeakPassword('aaaaaaaa')).toBe(true)
    expect(isWeakPassword('Qwerty123')).toBe(true)
    expect(isWeakPassword('Zielony-Rower-47')).toBe(false)
  })
  it('losowe hasło tymczasowe nie jest proste', () => {
    const p = randomTemporaryPassword()
    expect(p.length).toBeGreaterThanOrEqual(16)
    expect(isWeakPassword(p)).toBe(false)
  })
  it('sesja wydana przed zmianą hasła jest nieważna', () => {
    const changed = new Date('2026-12-10T12:00:00Z').toISOString()
    expect(sessionNotRevoked({ iat: Date.parse('2026-12-10T11:00:00Z') }, changed)).toBe(false)
    expect(sessionNotRevoked({}, changed)).toBe(false)
    expect(sessionNotRevoked({ iat: Date.parse('2026-12-10T12:00:01Z') }, changed)).toBe(true)
    expect(sessionNotRevoked({ iat: 1 }, null)).toBe(true)
  })
})
