import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * Audyt A-07 (17.12.2026): link rejestracji z WhatsAppa MiSKi (waToken) przypina numer do konta bez „KOD 123456”.
 * Był ważny 14 dni i działał wiele razy (przekazany dalej, podgląd linku w komunikatorze). Teraz jest jednorazowy:
 * drugie konto z tym samym linkiem nie dostaje numeru bez kodu z tego telefonu, a podgląd linku mówi „wykorzystany”.
 */

type Row = Record<string, unknown>
let tables: Record<string, Row[]> = {}
let seq = 0

vi.mock('@/lib/whatsapp/phone-claims', () => ({
  // numer nie jest zajęty (np. pierwsze konto zmieniło już numer) – sprawdzamy samą jednorazowość linku
  phoneOwner: async () => null,
  releaseDemoHolders: async () => {},
  createPhoneClaim: async () => null,
}))
vi.mock('@/lib/whatsapp/meta', () => ({ metaConfigured: () => true }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      const conds: ((r: Row) => boolean)[] = []
      let op = 'select'
      let payload: Row | null = null
      let head = false
      const q: Record<string, unknown> = {}
      const chain = () => q
      q.select = (_c?: string, o?: { head?: boolean }) => {
        if (o?.head) head = true
        return q
      }
      q.order = chain
      q.limit = chain
      q.eq = (k: string, v: unknown) => (conds.push(r => r[k] === v), q)
      q.in = (k: string, v: unknown[]) => (conds.push(r => v.includes(r[k])), q)
      q.is = (k: string, v: unknown) => (conds.push(r => (r[k] ?? null) === v), q)
      q.not = (k: string, _o: string, v: unknown) => (conds.push(r => (r[k] ?? null) !== v), q)
      q.gt = (k: string, v: string) => (conds.push(r => String(r[k]) > v), q)
      q.gte = (k: string, v: string) => (conds.push(r => String(r[k] ?? '') >= v), q)
      q.insert = (p: Row) => ((op = 'insert'), (payload = p), q)
      q.update = (p: Row) => ((op = 'update'), (payload = p), q)
      q.delete = () => ((op = 'delete'), q)
      const run = () => {
        const all = (tables[table] ??= [])
        if (op === 'insert') {
          const row = { id: `r${++seq}`, created_at: new Date().toISOString(), verified_at: null, ...payload }
          all.push(row)
          return { data: [row], error: null }
        }
        const hit = all.filter(r => conds.every(c => c(r)))
        if (op === 'update') hit.forEach(r => Object.assign(r, payload))
        if (op === 'delete') tables[table] = all.filter(r => !hit.includes(r))
        return { data: head ? null : hit, error: null, count: hit.length }
      }
      q.maybeSingle = async () => {
        const r = run()
        return { data: (r.data as Row[] | null)?.[0] ?? null, error: null }
      }
      q.single = q.maybeSingle
      q.then = (res: (v: unknown) => void) => res(run())
      return q
    },
  }),
}))

beforeEach(() => {
  vi.stubEnv('SESSION_SECRET', 'test-secret-0123456789abcdef')
  seq = 0
  tables = {
    users: [
      { id: 'u1', role: 'user', phone: null },
      { id: 'u2', role: 'user', phone: null },
    ],
    phone_verifications: [],
  }
})

const TOKEN = 'a'.repeat(60)
const link = { token: TOKEN, exp: Date.now() + 86_400_000 }

describe('A-07: link rejestracji z WhatsAppa jest jednorazowy', () => {
  it('pierwsza rejestracja dostaje numer, druga z tym samym linkiem już nie (czeka na KOD z telefonu)', async () => {
    const { attachPhoneFromWhatsAppLink } = await import('@/lib/whatsapp/phone-verify')
    expect(await attachPhoneFromWhatsAppLink('u1', '+48600100200', link)).toBe(true)
    expect(tables.users.find(u => u.id === 'u1')?.phone).toBe('+48600100200')

    expect(await attachPhoneFromWhatsAppLink('u2', '+48600100200', link)).toBe(false)
    expect(tables.users.find(u => u.id === 'u2')?.phone).toBeNull()
    // drugie konto może dostać numer tylko kodem wysłanym z tego telefonu
    const pending = tables.phone_verifications.filter(r => r.user_id === 'u2' && r.verified_at === null)
    expect(pending).toHaveLength(1)
    expect(String(pending[0].code)).toMatch(/^\d{6}$/)
  })

  it('inny link (nowa rozmowa z MiSKą) nadal działa', async () => {
    const { attachPhoneFromWhatsAppLink } = await import('@/lib/whatsapp/phone-verify')
    expect(await attachPhoneFromWhatsAppLink('u1', '+48600100200', link)).toBe(true)
    expect(await attachPhoneFromWhatsAppLink('u2', '+48600100300', { ...link, token: 'b'.repeat(60) })).toBe(true)
  })

  it('znacznik użycia nie jest traktowany jak kod „KOD 123456” do potwierdzenia', async () => {
    const { attachPhoneFromWhatsAppLink, pendingPhoneFor, confirmPhoneFromWhatsApp } =
      await import('@/lib/whatsapp/phone-verify')
    expect(await attachPhoneFromWhatsAppLink('u1', '+48600100200', link)).toBe(true)
    expect(await pendingPhoneFor('u1')).toBeNull()
    expect(await confirmPhoneFromWhatsApp('+48600100200', 'KOD 123456')).toBeNull()
  })

  it('podgląd użytego linku (/api/auth/wa-register) mówi, że został wykorzystany', async () => {
    const { sealGuestToken } = await import('@/lib/whatsapp/guest-core')
    const { getSessionSecret } = await import('@/lib/auth/session-token')
    const token = sealGuestToken(
      { phone: '+48600100200', code: null, exp: Date.now() + 86_400_000 },
      getSessionSecret(),
    )
    const { GET } = await import('@/app/api/auth/wa-register/route')
    const url = `/api/auth/wa-register?t=${token}`
    expect((await GET(new NextRequest(new URL(url, 'https://x')))).status).toBe(200)
    const { attachPhoneFromWhatsAppLink } = await import('@/lib/whatsapp/phone-verify')
    expect(await attachPhoneFromWhatsAppLink('u1', '+48600100200', { token, exp: Date.now() + 86_400_000 })).toBe(true)
    const res = await GET(new NextRequest(new URL(url, 'https://x')))
    expect(res.status).toBe(410)
  })
})
