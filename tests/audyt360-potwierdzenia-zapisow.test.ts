import { beforeEach, describe, expect, it, vi } from 'vitest'
import { tool } from 'ai'
import { z } from 'zod'
import { ChaosDb } from './helpers/chaos-supabase'

/** Audyt 360: osoba zawsze widzi, na co odpowiada TAK (SEC-10), a zapis dotyczy rekordu z pytania (SEC-11). */
const h = vi.hoisted(() => ({
  found: [] as Record<string, unknown>[],
  saved: [] as { tripId: string; items: { ref_id: string }[] }[],
}))
vi.mock('@/lib/hr/trips/store', () => ({
  tripCandidates: async () => h.found,
  loadTripItems: async () => new Map(),
  resolveItems: async (_s: unknown, _c: string, raw: { ref_id: string }[]) =>
    raw.map(r => ({ ...h.found.find(f => f.ref_id === r.ref_id), ...r })),
  saveTripItems: async (_s: unknown, o: { tripId: string; items: { ref_id: string }[] }) => {
    h.saved.push(o)
    return { ok: true }
  },
  recomputeTrip: async () => null,
}))

import { guardWriteTools, runPendingWrite, type PendingWriteRow, type ToolSet } from '@/lib/si-msk/pending-writes'
import { withWriteQuestion } from '@/lib/si-msk/pending-writes-core'
import { AT } from '@/lib/si-msk/assistant-actions-texts'
import { assistantTripTools } from '@/lib/si-msk/assistant-trip-tools'
import { actionLogTool } from '@/lib/si-msk/action-log'
import { dunningTool } from '@/lib/si-msk/dunning'
import { memoryTool } from '@/lib/si-msk/user-memory'
import type { MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'

let db: ChaosDb
let actions: MiskaAssistantAction[]
const opts = { toolCallId: 't', messages: [] }
const pending = () => db.rows('miska_pending_writes') as unknown as PendingWriteRow[]
const call = async (tools: ToolSet, name: string, args: unknown) =>
  (await tools[name].execute!(args, opts)) as Record<string, unknown>
const guard = (tools: ToolSet, channel: 'app' | 'whatsapp' = 'app', prepared?: { id: string; question: string }[]) =>
  guardWriteTools(tools, { supabase: db as never, userId: 'u1', companyId: 'c1', channel, actions: [], prepared })
const confirm = (tools: ToolSet, row = pending()[0]) => runPendingWrite(db as never, row, tools)

beforeEach(() => {
  db = new ChaosDb()
  db.clock = Date.now()
  actions = []
  h.found = []
  h.saved = []
})

describe('przypięcie dokumentu do delegacji', () => {
  const doc = (ref_id: string, score: number, amount = 420) => ({
    source: 'purchase',
    ref_id,
    kind: 'hotel',
    paid_by: 'employee',
    label: `Hotel ${ref_id}`,
    date: '2026-12-10',
    amount,
    currency: 'EUR',
    score,
  })
  const tools = () => assistantTripTools({ supabase: db as never, companyId: 'c1', userId: 'u1' }) as unknown as ToolSet
  beforeEach(() => {
    db.rows('business_trips').push({
      id: 'T1',
      company_id: 'c1',
      person_name: 'Marek Nowak',
      destination: 'Berlin',
      start_at: '2026-12-09T08:00',
      end_at: '2026-12-12T18:00',
      status: 'draft',
    })
    h.found = [doc('A', 5)]
  })

  it('pytanie pokazuje dokument, kwotę, delegację i kto zapłacił', async () => {
    await call(guard(tools()), 'przypnij_do_delegacji', { szukaj: 'hotel', osoba: 'Marek' })
    for (const x of ['Hotel A', '420.00 EUR', 'Marek Nowak, Berlin', '2026-12-09', 'працівник'])
      expect(pending()[0].question).toContain(x)
    expect(h.saved).toHaveLength(0)
  })

  it('nowy, lepiej pasujący dokument i nowa delegacja po pytaniu nie zmieniają celu', async () => {
    await call(guard(tools()), 'przypnij_do_delegacji', { szukaj: 'hotel', osoba: 'Marek' })
    h.found = [doc('B', 9), doc('A', 5)]
    db.rows('business_trips').unshift({ ...db.rows('business_trips')[0], id: 'T2', start_at: '2027-01-02T08:00' })
    expect((await confirm(tools())).ok).toBe(true)
    expect(h.saved.map(s => [s.tripId, s.items.map(i => i.ref_id)])).toEqual([['T1', ['A']]])
  })

  it('zmieniona kwota dokumentu albo wypłacona delegacja: bez zapisu', async () => {
    await call(guard(tools()), 'przypnij_do_delegacji', { szukaj: 'hotel', osoba: 'Marek' })
    h.found = [doc('A', 5, 9999)]
    expect((await confirm(tools())).ok).toBe(false)
    h.found = [doc('A', 5)]
    db.rows('business_trips')[0].status = 'paid'
    expect((await confirm(tools())).ok).toBe(false)
    expect(h.saved).toHaveLength(0)
  })

  it('nic nie pasuje: model dostaje błąd, a nie ma czego potwierdzać', async () => {
    h.found = []
    expect((await call(guard(tools()), 'przypnij_do_delegacji', { szukaj: 'xx' })).ok).toBe(false)
    expect(pending()).toHaveLength(0)
  })
})

describe('inne zapisy wskazane numerem albo nazwą', () => {
  it('„cofnij punkt 1” dotyczy wpisu z pytania, choć lista się przesunęła', async () => {
    const entry = (id: string, min: number) => ({
      id,
      user_id: 'u1',
      label: `Zmiana ${id}`,
      undo: { kind: 'reminder', id },
      undone_at: null,
      created_at: new Date(Date.now() - min * 60_000).toISOString(),
      company_id: null,
    })
    db.rows('miska_action_log').push(entry('stara', 10))
    const tools = () => ({ dziennik: actionLogTool({ supabase: db as never, userId: 'u1', actions }) }) as ToolSet
    await call(guard(tools()), 'dziennik', { akcja: 'cofnij', nr: 1 })
    expect(pending()[0].question).toContain('Zmiana stara')
    db.rows('miska_action_log').push(entry('nowa', 1))
    await confirm(tools())
    expect(actions).toMatchObject([{ type: 'log-undo', id: 'stara' }])
  })

  it('„nie ponaglaj X”: faktura wystawiona po pytaniu nie jest wstrzymana', async () => {
    const inv = (id: string) => ({
      id,
      number: `FV/${id}`,
      buyer_name: 'Kupiec',
      company_id: 'c1',
      status: 'issued',
      payment_status: 'unpaid',
      reminders_disabled: false,
    })
    db.rows('sales_invoices').push(inv('1'))
    const tools = () =>
      ({ windykacja: dunningTool({ supabase: db as never, companyId: 'c1', canEdit: true, actions }) }) as ToolSet
    await call(guard(tools()), 'windykacja', { akcja: 'wstrzymaj', kto: 'Kupiec' })
    expect(pending()[0].question).toContain('FV/1')
    db.rows('sales_invoices').push(inv('2'))
    expect((await confirm(tools())).ok).toBe(true)
    expect(db.rows('sales_invoices').map(r => r.reminders_disabled)).toEqual([true, false])
  })

  it('„zapomnij punkt 1”: znika pozycja z pytania, a zwykły zapis pamięci działa jak dotąd', async () => {
    db.unique('miska_user_prefs', ['user_id'])
    db.rows('miska_user_prefs').push({ user_id: 'u1', memory: ['Pierwsza', 'Druga'], ask_first: false })
    const labels = { saved: String, forgot: String, askFirst: String }
    const tools = () =>
      ({ pamiec: memoryTool({ supabase: db as never, userId: 'u1', companyId: 'c1', actions, labels }) }) as ToolSet
    await call(guard(tools()), 'pamiec', { akcja: 'zapomnij', tekst: '1' })
    expect(pending()[0].question).toContain('Pierwsza')
    db.rows('miska_user_prefs')[0].memory = ['Nowa', 'Pierwsza', 'Druga']
    await confirm(tools())
    expect(db.rows('miska_user_prefs')[0].memory).toEqual(['Nowa', 'Druga'])
    await call(guard(tools()), 'pamiec', { akcja: 'zapamietaj', tekst: 'Trzecia' })
    await confirm(tools(), pending()[1])
    expect(db.rows('miska_user_prefs')[0].memory).toEqual(['Nowa', 'Druga', 'Trzecia'])
  })
})

describe('WhatsApp: pytanie przed TAK', () => {
  const absence = () => ({
    dodaj_nieobecnosc: tool({
      description: 'x',
      inputSchema: z.object({ kto: z.string(), od: z.string() }),
      execute: async () => ({ ok: true }),
    }),
  })

  it('w jednej odpowiedzi czeka najwyżej jeden zapis, także przy równoległych wywołaniach', async () => {
    const prepared: { id: string; question: string }[] = []
    const t = guard(absence() as ToolSet, 'whatsapp', prepared)
    const res = await Promise.all(['Jan', 'Ewa'].map(kto => call(t, 'dodaj_nieobecnosc', { kto, od: '2027-01-04' })))
    expect(res.map(r => r.ok ?? true)).toEqual([true, false])
    expect(pending().filter(p => p.status !== 'cancelled')).toHaveLength(1)
    expect(prepared).toEqual([{ id: pending()[0].id, question: pending()[0].question }])
  })

  it('odpowiedź zawsze kończy się zapisanym pytaniem i prośbą o TAK, raz', () => {
    const q = 'Zapisać nieobecność: Jan, 2027-01-04?'
    for (const text of ['Gotowe, przygotowałam.', '', `Jasne! ${q} ${AT.pw.waAsk}`]) {
      const out = withWriteQuestion(text, q, false)
      expect(out.endsWith(`${q}\n\n${AT.pw.waAsk}`)).toBe(true)
      expect(out.split(q)).toHaveLength(2)
    }
    expect(withWriteQuestion('Zwykła odpowiedź', null, false)).toBe('Zwykła odpowiedź')
  })

  it('ze szkicem faktury zapis nie czeka na to samo TAK', () => {
    const out = withWriteQuestion('Szkic faktury… Odpisz TAK, żeby wystawić.', 'Zapisać X?', true)
    expect(out).toContain('Zapisać X?')
    expect(out).toContain('нічого не')
    expect(out).not.toContain(AT.pw.waAsk)
  })
})
