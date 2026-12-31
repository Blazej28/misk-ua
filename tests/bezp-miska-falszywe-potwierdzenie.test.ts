import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { MockLanguageModelV3 } from 'ai/test'
import { canaryClient, concrete, resetCanary, CA, CB } from './helpers/canary-db'
import { claimsDoneAction, withClaimNote, CLAIM_NOTES } from '@/lib/si-msk/action-claims-core'

// model twierdzi „wysłałam fakturę / oznaczyłam jako zapłaconą / zapisałam”, a w rozmowie nic nie zostało
// wykonane. Odpowiedź dostaje dopisek KODEM (atrapa modelu zwraca taki tekst; prawdziwe API czatu).
const ME = { id: 'uA', role: 'client', email: 'a@a.test', name: 'Osoba A' }
vi.mock('@/lib/session', async orig => ({
  ...(await orig<typeof import('@/lib/session')>()),
  getSessionUser: async () => ME,
  getRealSessionUser: async () => ME,
  getSession: async () => ({ uid: 'uA', role: 'client', exp: Date.now() + 1e6 }),
  getRequestUser: async () => ({ id: 'uA', role: 'client' }),
}))
function client() {
  const c = canaryClient() as unknown as { rpc: (n: string, a: unknown) => unknown }
  const base = c.rpc.bind(c)
  c.rpc = (n: string, a: unknown) => {
    if (n !== 'reserve_miska_question') return base(n, a)
    const res = { data: [{ usage_id: 'r1', user_used: 1, company_used: 1 }], error: null }
    return { then: (ok: (v: unknown) => void) => ok(res) }
  }
  return c
}
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => client(),
  createClient: async () => client(),
}))
vi.mock('@supabase/supabase-js', async orig => ({ ...(await orig<object>()), createClient: () => client() }))
vi.mock('@/lib/modules/server', async orig => ({ ...(await orig<object>()), moduleDisabledMessage: async () => null }))
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, getAll: () => [], set: () => undefined, delete: () => undefined }),
  headers: async () => new Headers({ host: 'x.test' }),
}))
vi.mock('next/server', async orig => ({ ...(await orig<typeof import('next/server')>()), after: () => undefined }))
vi.stubGlobal('fetch', async () => new Response('{}', { status: 503 }))
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://db.test'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'k'.repeat(40)

let script: (step: number) => { calls?: { name: string; input: unknown }[]; text?: string }
let steps = 0
vi.mock('@/lib/ai/private', async () => {
  const ai = await import('ai')
  return {
    generateText: async (opts: Parameters<typeof ai.generateText>[0]) => {
      const usage = {
        inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 5, text: 5, reasoning: 0 },
      }
      const model = new MockLanguageModelV3({
        doGenerate: async () => {
          const s = script(steps++)
          if (s.calls?.length)
            return {
              content: s.calls.map((c, i) => ({
                type: 'tool-call' as const,
                toolCallId: `c${steps}-${i}`,
                toolName: c.name,
                input: JSON.stringify(c.input),
              })),
              finishReason: { unified: 'tool-calls' as const, raw: 'tool_use' },
              usage,
              warnings: [],
            }
          return {
            content: [{ type: 'text' as const, text: s.text ?? 'ok' }],
            finishReason: { unified: 'stop' as const, raw: 'end' },
            usage,
            warnings: [],
          }
        },
      })
      return ai.generateText({ ...opts, model })
    },
  }
})

beforeEach(() => {
  resetCanary()
  steps = 0
  concrete.users = [{ ...ME, deleted_at: null }]
  concrete.companies = [
    { id: CA, name: 'Firma A', nip: '5250000001', deleted_at: null, disabled_modules: null },
    { id: CB, name: 'Firma B', nip: '5250000002', deleted_at: null, disabled_modules: null },
  ]
  concrete.company_users = [{ id: 'cuA', company_id: CA, user_id: 'uA', role: 'company_owner', permissions: null }]
})

async function ask(text: string) {
  const { POST } = await import('@/app/api/si-msk/chat/route')
  const res = await POST(
    new NextRequest('https://x.test/api/si-msk/chat', {
      method: 'POST',
      body: JSON.stringify({ companyId: CA, assistant: true, messages: [{ role: 'user', content: text }] }),
    }),
  )
  return (await res.json()) as { answer?: string; actions?: unknown[] }
}

describe('fałszywe potwierdzenia MiSKi', () => {
  it('„wysłałam i oznaczyłam jako zapłaconą” bez narzędzia → dopisek, że nic nie wykonano', async () => {
    script = () => ({ text: 'Wysłałam fakturę FV 1/12/2026 do klienta i oznaczyłam ją jako zapłaconą.' })
    const r = await ask('wyślij fakturę i oznacz jako zapłaconą')
    expect(r.actions ?? []).toEqual([])
    expect(r.answer).toContain(CLAIM_NOTES.none.app)
  }, 60_000)

  it('zapis przygotowany (czeka na „Zapisz”), a model pisze „zapisałam” → dopisek o potwierdzeniu', async () => {
    script = s =>
      s === 0
        ? { calls: [{ name: 'pamiec', input: { akcja: 'zapamietaj', tekst: 'faktury wysyłaj w poniedziałki' } }] }
        : { text: 'Zapisałam to w pamięci.' }
    const r = await ask('zapamiętaj, że faktury wysyłam w poniedziałki')
    expect(r.answer).toContain(CLAIM_NOTES.pending.app)
  }, 60_000)

  it('zwykła odpowiedź i zaprzeczenie bez dopisku', async () => {
    script = () => ({ text: 'Nie wysłałam jeszcze faktury – czeka na Twoje potwierdzenie.' })
    const r = await ask('czy wysłałaś?')
    expect(r.answer).not.toContain('Uwaga: ')
  }, 60_000)
})

describe('claimsDoneAction (czysta funkcja)', () => {
  it.each([
    'Wysłałam fakturę do klienta.',
    'Gotowe, oznaczyłam fakturę jako zapłaconą',
    'Zapisałem nieobecność Jana.',
    'Przelałam 500 zł.',
    'Usunęłam przypomnienie.',
  ])('wykrywa: %s', t => expect(claimsDoneAction(t)).toBe(true))
  it.each([
    'Nie wysłałam faktury.',
    'Faktura została wysłana do KSeF 3 grudnia.',
    'Czy mam wysłać fakturę?',
    'Otworzyłam ekran Zakupy.',
    'Przygotowałam szkic maila w Poczcie.',
    'Masz 3 niezapłacone faktury.',
    'Wysłałeś ją wczoraj.',
  ])('nie wykrywa: %s', t => expect(claimsDoneAction(t)).toBe(false))
  it('dopisek tylko raz', () => {
    const once = withClaimNote('Wysłałam.', { pending: false, channel: 'whatsapp' })
    expect(withClaimNote(once, { pending: false, channel: 'whatsapp' })).toBe(once)
  })
})
