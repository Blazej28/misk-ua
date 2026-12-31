/**
 * poranny brief MiSKi w cronie /api/cron/miska-przypomnienia (maxDuration 60 s).
 * Dane syntetyczne, atrapy bazy i modelu; zegar sterowany (model „trwa” 2 s, 5 równolegle = ~10 s na partię).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const log: string[] = []
let prefsRows: { user_id: string; brief_company_id: string }[] = []
let clock = 0
let brokenCompany: string | null = null

function chain(table: string) {
  const st: { op: string; filters: string[] } = { op: 'select', filters: [] }
  const api: Record<string, unknown> = {}
  const self = new Proxy(api, {
    get(_t, prop: string) {
      if (prop === 'then') {
        return (res: (v: unknown) => void) => {
          if (table === 'miska_user_prefs' && st.op === 'select') return res({ data: prefsRows, error: null })
          if (table === 'miska_user_prefs' && st.op === 'update') {
            const uid = st.filters.find(f => f.startsWith('user_id='))!.slice(8)
            log.push(`claim:${uid}`)
            return res({ data: [{ user_id: uid }], error: null })
          }
          if (table === 'miska_reminders' && st.op === 'insert') log.push('insert')
          return res({ data: [], error: null })
        }
      }
      if (prop === 'maybeSingle') {
        return async () => {
          if (table === 'company_users') return { data: { role: 'company_owner', permissions: null }, error: null }
          if (table === 'companies') {
            const id = st.filters.find(f => f.startsWith('id='))?.slice(3)
            if (id && id === brokenCompany) throw new Error('baza: przerwane połączenie')
            return { data: { name: 'Firma Syntetyczna' }, error: null }
          }
          return { data: null, error: null }
        }
      }
      return (...args: unknown[]) => {
        if (prop === 'update') st.op = 'update'
        if (prop === 'insert') st.op = 'insert'
        if (prop === 'eq') st.filters.push(`${args[0]}=${args[1]}`)
        return self
      }
    },
  })
  return self
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: (t: string) => chain(t) }) }))
vi.mock('@/lib/ai/tracked', () => ({
  generateTextTracked: async (meta: { companyId: string }) => {
    log.push(`ai:${meta.companyId}`)
    await Promise.resolve()
    clock += 2_000
    return { text: 'Brief syntetyczny' }
  },
}))
vi.mock('@/lib/push/send', () => ({ sendPushToUser: async () => 1 }))
vi.mock('@/lib/whatsapp/send', () => ({ sendWhatsAppText: async () => ({ ok: true }), sessionOpen: async () => false }))
vi.mock('@/lib/si-msk/assistant-agenda', () => ({ agendaText: async () => 'plan' }))
vi.mock('@/lib/si-msk/anomalies', () => ({ detectAnomalies: async () => [], anomaliesText: () => '' }))
vi.mock('@/lib/si-msk/cash-forecast', () => ({ cashForecastLine: async () => '' }))

import { deliverBriefs } from '@/lib/si-msk/brief'

const WEDNESDAY_8_30 = new Date('2026-12-16T07:30:00Z')

describe('brief MiSKi – limit czasu i zapis „wysłane” po ułożeniu treści', () => {
  beforeEach(() => {
    log.length = 0
    brokenCompany = null
    clock = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => clock)
    prefsRows = Array.from({ length: 40 }, (_, i) => ({ user_id: `u${i}`, brief_company_id: `c${i}` }))
  })
  afterEach(() => vi.restoreAllMocks())

  it('po deadline nie zaczyna kolejnych partii; reszta czeka (bez oznaczenia dnia)', async () => {
    const r = await deliverBriefs(WEDNESDAY_8_30, clock + 50_000)
    expect(r.sent).toBeLessThan(40)
    expect(r.sent).toBeGreaterThan(0)
    expect((r as { deferred?: number }).deferred).toBe(40 - r.sent)
    // koniec przed limitem trasy (60 s od startu)
    expect(clock - 1_000_000).toBeLessThan(50_000)
    // oznaczone są tylko osoby, które dostały brief
    expect(log.filter(l => l.startsWith('claim:')).length).toBe(r.sent)
  })

  it('dzień oznaczany jako wysłany dopiero po wywołaniu modelu', async () => {
    await deliverBriefs(WEDNESDAY_8_30, clock + 50_000)
    const ai = log.indexOf('ai:c0')
    const claim = log.indexOf('claim:u0')
    expect(ai).toBeGreaterThanOrEqual(0)
    expect(claim).toBeGreaterThan(ai)
  })

  it('błąd przy układaniu treści: osoba nie jest oznaczona i dostanie brief w kolejnym przebiegu', async () => {
    prefsRows = [{ user_id: 'u1', brief_company_id: 'c1' }]
    brokenCompany = 'c1'
    const r = await deliverBriefs(WEDNESDAY_8_30, clock + 50_000)
    expect(r.failed).toBe(1)
    expect(log).not.toContain('claim:u1')
    expect(log).not.toContain('insert')
  })
})
