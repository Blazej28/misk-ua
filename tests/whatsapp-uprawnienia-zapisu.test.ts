import { IS_UA } from '@/lib/country'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

/** Zapisy z WhatsAppa mają te same blokady co w aplikacji: zawieszone biuro (SEC-24), uprawnienie KSeF (SEC-25). */
const h = vi.hoisted(() => ({
  db: null as unknown as ChaosDb,
  issue: vi.fn(async (_id: string, o: { ksef: boolean }) => ({
    ok: true,
    number: 'FV/1',
    message: o.ksef ? 'wystawiono' : 'wystawiono\nNie wysłałem jej do KSeF – zrobisz to w aplikacji.',
  })),
  ask: vi.fn(async (_o: Record<string, unknown>) => ({ ok: false, error: 'x' })),
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => h.db }))
vi.mock('@/lib/invoicing/protocol-draft', async original => ({
  ...(await original<typeof import('@/lib/invoicing/protocol-draft')>()),
  issueProtocolInvoice: h.issue,
}))
vi.mock('@/lib/si-msk/ask', () => ({ askSiMsk: h.ask }))

const PHONE = '+48500100200'
const member = (user_id: string, company_id: string, role: string, permissions: string[] | null = null) => ({
  user_id,
  company_id,
  role,
  permissions,
})
let sid = 0

/** Wiadomość z telefonu osoby u1; wynik pracy w tle dołączony do odpowiedzi. */
async function say(body: string) {
  vi.resetModules() // lista zawieszonych biur jest zapamiętana na 30 s
  const { handleIncomingWhatsApp } = await import('@/lib/whatsapp/incoming')
  const r = await handleIncomingWhatsApp({
    from: `whatsapp:${PHONE}`,
    to: 'whatsapp:+48111',
    messageSid: `SM${++sid}`,
    accountSid: 'AC',
    body,
    numMedia: 0,
    mediaFiles: [],
    rawPayload: {},
    startTime: Date.now(),
  } as never)
  return [r.reply, await r.background?.()].filter(Boolean).join('\n')
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.db = new ChaosDb()
  h.db.clock = Date.now()
  h.db.tables.users = [{ id: 'u1', name: 'Anna', email: 'a@t', phone: PHONE, role: 'accountant', is_demo: false }]
  h.db.tables.companies = [
    { id: 'biuro', name: 'Biuro Alfa', nip: null, deleted_at: null },
    { id: 'klient', name: 'Klient Beta', nip: null, deleted_at: null },
  ]
  h.db.tables.company_users = [member('u1', 'biuro', 'company_owner'), member('u1', 'klient', 'accountant')]
  h.db.tables.office_commission_offices = [{ company_id: 'biuro', suspended_at: '2026-12-01T00:00:00Z' }]
  h.db.tables.whatsapp_pending_invoices = [
    {
      id: 'p1',
      company_id: 'klient',
      invoice_id: 'inv-1',
      user_id: 'u1',
      status: 'pending',
      kind: 'protocol',
      created_at: new Date().toISOString(),
    },
  ]
})

describe('SEC-24: zawieszone biuro na WhatsAppie', () => {
  it('„TAK” do szkicu z protokołu nie wystawia faktury klienta, szkic czeka dalej', async () => {
    expect(await say('TAK')).toMatch(/Biuro jest zawieszone/)
    expect(h.issue).not.toHaveBeenCalled()
    expect(h.db.rows('whatsapp_pending_invoices')[0].status).toBe('pending')
  })

  it('biuro bez zawieszenia wystawia jak dotąd', async () => {
    h.db.tables.office_commission_offices = []
    expect(await say('TAK')).toMatch(/wystawiono/)
    expect(h.issue).toHaveBeenCalledOnce()
  })

  it('klient zawieszonego biura (Właściciel swojej firmy) wystawia jak dotąd', async () => {
    h.db.tables.company_users = [member('u1', 'klient', 'company_owner'), member('inna', 'biuro', 'company_owner')]
    await say('TAK')
    expect(h.issue).toHaveBeenCalledOnce()
  })

  it.skipIf(IS_UA)('zapis bez pytania o uprawnienia (nieobecność) też jest wstrzymany', async () => {
    expect(await say('nie ma mnie od 21 grudnia do 23 grudnia')).toMatch(/Biuro jest zawieszone/)
    expect(h.db.rows('planned_absences')).toEqual([])
  })

  it('pomoc działa, a MiSKa odpowiada, tylko niczego nie przygotowuje do zapisu', async () => {
    expect(await say('pomoc')).not.toMatch(/zawieszone/)
    await say('Klient Beta: jakie mam ostatnie koszty?')
    expect(h.ask.mock.calls[0][0]).toMatchObject({ writeBlocked: expect.stringMatching(/zawieszone/) })
  })

  it('narzędzia MiSKi: zapis odmówiony z powodem, odczyt bez zmian', async () => {
    const { guardWriteTools } = await import('@/lib/si-msk/pending-writes')
    const execute = vi.fn(async () => ({ ok: true }))
    const tools = guardWriteTools({ zapisz_a1: { execute }, windykacja: { execute } } as never, {
      supabase: h.db as never,
      userId: 'u1',
      companyId: 'klient',
      channel: 'whatsapp',
      writeBlocked: 'Biuro jest zawieszone',
    }) as Record<string, { execute: (a: unknown, o: unknown) => Promise<unknown> }>
    expect(await tools.zapisz_a1.execute({}, {})).toEqual({ ok: false, blad: 'Biuro jest zawieszone' })
    expect(execute).not.toHaveBeenCalled()
    expect(await tools.windykacja.execute({ akcja: 'lista' }, {})).toEqual({ ok: true })
    expect(h.db.rows('miska_pending_writes')).toEqual([])
  })
})

describe('SEC-25: wysyłka do KSeF z WhatsAppa tylko z uprawnieniem KSeF', () => {
  beforeEach(() => {
    h.db.tables.office_commission_offices = []
    h.db.tables.company_users = [member('u1', 'klient', 'invoicer', ['invoices'])]
  })

  it.skipIf(IS_UA)('TAK przy samych Fakturach wystawia bez wysyłki i mówi dlaczego', async () => {
    const reply = await say('TAK')
    expect(h.issue).toHaveBeenCalledWith('inv-1', expect.objectContaining({ ksef: false }))
    expect(reply).toMatch(/nie masz w tej firmie uprawnienia KSeF/)
    expect(reply).not.toMatch(/wysyłam do KSeF/)
  })

  it.skipIf(IS_UA)('faktury ze zdjęć (paczka) – tak samo', async () => {
    h.db.rows('whatsapp_pending_invoices')[0].kind = 'photo'
    expect(await say('TAK')).toMatch(/nie masz w tej firmie uprawnienia KSeF/)
    expect(h.issue).toHaveBeenCalledWith('inv-1', expect.objectContaining({ ksef: false }))
  })

  it('liczy się firma szkicu, a nie firma z rozmowy', async () => {
    h.db.tables.company_users = [
      member('u1', 'biuro', 'company_owner'),
      member('u1', 'klient', 'invoicer', ['invoices']),
    ]
    await say('TAK')
    expect(h.issue).toHaveBeenCalledWith('inv-1', expect.objectContaining({ ksef: false }))
  })

  it.skipIf(IS_UA)('z uprawnieniem KSeF wysyła jak dotąd, a „TAK BEZ KSEF” nie wspomina o uprawnieniu', async () => {
    h.db.tables.company_users = [member('u1', 'klient', 'invoicer', ['invoices', 'ksef'])]
    await say('TAK')
    expect(h.issue).toHaveBeenLastCalledWith('inv-1', expect.objectContaining({ ksef: true }))
    h.db.rows('whatsapp_pending_invoices')[0].status = 'pending'
    expect(await say('TAK BEZ KSEF')).not.toMatch(/uprawnienia/)
  })
})
