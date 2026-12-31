/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Test kompletności WRITE_GUARDS (C-07, red team 18.12.2026 RC-03). Buduje WSZYSTKIE narzędzia MiSKi (czat w aplikacji + WhatsApp)
 * z rejestrującą atrapą Supabase, wywołuje execute KAŻDEGO narzędzia (po wszystkich wartościach pól enum)
 * PO guardWriteTools i zapisuje, które narzędzia wykonały zapis (insert/update/upsert/delete) bez potwierdzenia.
 * Czułość sprawdzona mutacjami (18.12.2026): usunięcie z WRITE_GUARDS pamiec, zapisz_sugestie, windykacja – test pada;
 * dodaj_nieobecnosc i przypomnienie – atrapa nie dochodzi do zapisu (wymagają danych osoby), więc ich nie łapie.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest'
import { asSchema } from 'ai'

const writes: { table: string; op: string }[] = []
let current = ''
const hits: Record<string, Set<string>> = {}
const ROW: any = {
  id: '00000000-0000-0000-0000-000000000003',
  company_id: '00000000-0000-0000-0000-0000000000c1',
  user_id: '00000000-0000-0000-0000-0000000000a1',
  name: 'Jan Kowalski',
  full_name: 'Jan Kowalski',
  first_name: 'Jan',
  last_name: 'Kowalski',
  status: 'active',
  role: 'employee',
  email: 'jan@example.test',
  date_from: '2026-12-20',
  date_to: '2026-12-21',
  start_date: '2026-12-20',
  end_date: '2026-12-21',
  created_at: '2026-12-18T00:00:00Z',
  enabled: true,
  settings: {},
}
function stub(): any {
  let table = ''
  let single = false
  const handler: ProxyHandler<any> = {
    get(_t, p) {
      if (p === 'then')
        return (res: any) =>
          res({
            data:
              table === 'miska_pending_writes'
                ? { id: '00000000-0000-0000-0000-000000000001' }
                : single
                  ? { ...ROW }
                  : [{ ...ROW }],
            error: null,
            count: 0,
          })
      if (p === 'from')
        return (t: string) => {
          table = t
          single = false
          return proxy
        }
      if (p === 'single' || p === 'maybeSingle')
        return () => {
          single = true
          return proxy
        }
      if (['insert', 'update', 'upsert', 'delete'].includes(String(p)))
        return () => {
          if (table !== 'miska_pending_writes' && table !== 'miska_conversations') {
            ;(hits[current] ??= new Set()).add(`${String(p)}:${table}`)
          }
          return proxy
        }
      if (p === 'rpc')
        return (fn: string) => {
          table = 'rpc:' + fn
          ;(hits[current] ??= new Set()).add(`rpc:${fn}`)
          return proxy
        }
      return () => proxy
    },
  }
  const proxy: any = new Proxy(function () {}, handler)
  return proxy
}
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => stub(),
  createClient: async () => stub(),
}))
globalThis.fetch = (async () => new Response('{}', { status: 200 })) as any

function gen(s: any, variants: Record<string, any>): any {
  if (!s) return null
  if (s.anyOf) return gen(s.anyOf.find((x: any) => x.type !== 'null') ?? s.anyOf[0], variants)
  if (s.enum) return s.enum[0]
  switch (s.type) {
    case 'object': {
      const o: any = {}
      for (const [k, v] of Object.entries<any>(s.properties ?? {}))
        o[k] = k in variants ? variants[k] : gen(v, variants)
      return o
    }
    case 'array':
      return [gen(s.items, variants)]
    case 'string':
      return s.format === 'uuid'
        ? '00000000-0000-0000-0000-000000000002'
        : /date|od|do/.test(JSON.stringify(s))
          ? '2026-12-20'
          : 'Jan Kowalski'
    case 'number':
    case 'integer':
      return s.minimum ?? 1
    case 'boolean':
      return true
  }
  return 'x'
}
function enumFields(s: any): Record<string, any[]> {
  const out: Record<string, any[]> = {}
  for (const [k, v] of Object.entries<any>(s?.properties ?? {})) {
    const e = v.enum ?? v.anyOf?.find((x: any) => x.enum)?.enum
    if (e) out[k] = e
  }
  return out
}

/** Świadome wyjątki (zapis bez karty potwierdzenia) – każdy z powodem. */
const KNOWN_UNGUARDED: Record<string, string> = {
  forma_opodatkowania:
    'zapisuje tylko rekomendację w historii „Przegląd form opodatkowania”, nie zmienia formy firmy (ryzyko P3, decyzja właściciela)',
  utworz_szkic_faktury: 'tworzy szkic (status draft) tylko na prośbę o fakturę; wystawienie wymaga osobnego kliknięcia',
}

describe('C-07: każde narzędzie MiSKi, które zapisuje, wymaga potwierdzenia', () => {
  let all: Record<string, any> = {}
  beforeAll(async () => {
    const { guardWriteTools } = await import('@/lib/si-msk/pending-writes')
    const { appWriteTools, whatsappWriteTools } = await import('@/lib/si-msk/write-tools')
    const { assistantDataTools } = await import('@/lib/si-msk/assistant-data-tools')
    const { assistantCalendarTools } = await import('@/lib/si-msk/assistant-calendar-tools')
    const { contractorCheckTool } = await import('@/lib/si-msk/contractor-check')
    const { officeTool } = await import('@/lib/si-msk/office')
    const { taxFormReviewTool } = await import('@/lib/si-msk/tax-form-review-tool')
    const { invoiceDraftTool, newDraftState } = await import('@/lib/si-msk/invoice-draft')
    const { lineSearchTool } = await import('@/lib/si-msk/line-search')
    const { purchaseTool } = await import('@/lib/si-msk/purchases')
    const { docSearchTool } = await import('@/lib/si-msk/doc-search')
    const { cashForecastTool } = await import('@/lib/si-msk/cash-forecast')
    const { taxSavingsTool } = await import('@/lib/si-msk/tax-savings-tool')
    const supabase = stub()
    const companyId = '00000000-0000-0000-0000-0000000000c1'
    const userId = '00000000-0000-0000-0000-0000000000a1'
    const actions: any[] = []
    const sections = ['sales', 'costs', 'taxes', 'hr', 'payroll', 'bank', 'documents']
    const raw = {
      ...assistantDataTools({
        supabase,
        companyId,
        actions,
        missing: [],
        sales: true,
        contractors: true,
        canEdit: true,
      } as any),
      ...assistantCalendarTools({ userId, actions, missing: [] }),
      ...appWriteTools({
        supabase,
        companyId,
        access: {
          userId,
          role: 'company_owner',
          permissions: ['invoices', 'hr', 'finance'],
          isSuperAdmin: false,
          preview: false,
        },
        sections,
        actions,
      }),
      ...whatsappWriteTools({ supabase, companyId, userId, permissions: ['hr', 'invoices'], isSuperAdmin: false }),
      sprawdz_kontrahenta: contractorCheckTool({ supabase, companyId, userId, isSuperAdmin: false, missing: [] }),
      biuro: officeTool({ supabase, userId, actions }),
      forma_opodatkowania: taxFormReviewTool({ companyId, userId, missing: [] } as any),
      utworz_szkic_faktury: invoiceDraftTool({
        companyId,
        companyName: 'RC Firma',
        companyNip: '1234567890',
        userId,
        state: newDraftState(),
      } as any),
      pozycje_faktur: lineSearchTool(supabase, companyId, []),
      suma_zakupow: purchaseTool(supabase, companyId, []),
      szukaj_dokumentow: docSearchTool(supabase, { userId, companyId, isSuperAdmin: false }, []),
      prognoza_gotowki: cashForecastTool({ supabase, companyId, sections }),
      jak_placic_mniej: taxSavingsTool({
        companyId,
        role: 'company_owner',
        permissions: ['finance', 'bank', 'documents'],
        isSuperAdmin: false,
        missing: [],
      }),
    }
    all = guardWriteTools(raw as any, { supabase, userId, companyId, channel: 'app', actions })
  }, 60_000)

  it('wywołuje wszystkie narzędzia i wypisuje zapisy bez potwierdzenia', async () => {
    for (const [name, t] of Object.entries(all)) {
      if (!t?.execute) continue
      const js: any = asSchema(t.inputSchema).jsonSchema
      const en = enumFields(js)
      const combos: Record<string, any>[] = [{}]
      for (const [k, vals] of Object.entries(en)) for (const v of vals) combos.push({ [k]: v })
      for (const c of combos) {
        current = `${name}${Object.keys(c).length ? `(${JSON.stringify(c)})` : ''}`
        try {
          await Promise.race([
            t.execute(gen(js, c), { toolCallId: 'x', messages: [] }),
            new Promise(r => setTimeout(r, 3000)),
          ])
        } catch {
          /* atrapa bazy zwraca null – błędy po drodze nie przeszkadzają, liczą się zapisy przed nimi */
        }
      }
    }
    const unguardedWrites = Object.entries(hits)
      .filter(([, v]) => [...v].some(x => !x.startsWith('rpc:')))
      .map(([k]) => k.replace(/\(.*$/, ''))
      .filter(k => !KNOWN_UNGUARDED[k])
    // Nowe narzędzie, które zapisuje: dopisz je do WRITE_GUARDS (lib/si-msk/pending-writes-core.ts) albo – po decyzji –
    // do KNOWN_UNGUARDED z powodem.
    expect([...new Set(unguardedWrites)]).toEqual([])
  }, 120_000)
})
