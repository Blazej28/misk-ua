import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * Zadanie 17 – wystawianie faktur przez WhatsApp: cały proces na atrapie bazy.
 * Prośba UA („Виставити від Goldfish рахунок для ТОВ Ромашка …”) → firma wystawcy → szkic z danymi z prośby →
 * oczekujące potwierdzenie → „NIP …” uzupełnia nabywcę → „TAK” wystawia raz (drugie „TAK” nic nie robi).
 */

type Row = Record<string, unknown>
const db: Record<string, Row[]> = {}

/** Minimalna atrapa klienta Supabase: select / insert / update z filtrami eq, gte, order, limit. */
function fakeClient() {
  return {
    from(table: string) {
      db[table] ??= []
      const filters: ((r: Row) => boolean)[] = []
      let op: 'select' | 'update' | 'insert' = 'select'
      let patch: Row = {}
      let limit = Infinity
      let returning = false
      const run = () => {
        const rows = db[table].filter(r => filters.every(f => f(r)))
        if (op === 'update') {
          rows.forEach(r => Object.assign(r, patch))
          return { data: returning ? rows.map(r => ({ ...r })) : null, error: null }
        }
        return { data: rows.slice(0, limit).map(r => ({ ...r })), error: null }
      }
      const b = {
        select: () => {
          if (op !== 'select') returning = true
          return b
        },
        insert: (row: Row) => {
          op = 'insert'
          db[table].push({
            id: `id-${db[table].length + 1}`,
            status: 'pending',
            created_at: new Date().toISOString(),
            ...row,
          })
          return Promise.resolve({ data: null, error: null })
        },
        update: (p: Row) => {
          op = 'update'
          patch = p
          return b
        },
        eq: (k: string, v: unknown) => (filters.push(r => r[k] === v), b),
        in: (k: string, v: unknown[]) => (filters.push(r => v.includes(r[k])), b),
        gte: (k: string, v: string) => (filters.push(r => String(r[k]) >= v), b),
        order: () => b,
        limit: (n: number) => ((limit = n), b),
        maybeSingle: () => Promise.resolve({ data: (run().data as Row[] | null)?.[0] ?? null, error: null }),
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
      }
      return b
    },
  }
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))

const summary = {
  invoiceId: 'inv-1',
  companyName: 'Goldfish sp. z o.o.',
  buyerName: 'X',
  buyerNip: null,
  items: [{ name: 'Doradztwo', unit: 'usł.', quantity: 1, unit_price: 5000, net: 5000, vat_rate: '20' }],
  net: 5000,
  vat: 1150,
  gross: 6150,
  currency: 'UAH',
  issueDate: null,
  saleDate: '2026-12-08',
  dueDate: '2026-12-22',
  dueDays: 14,
  splitPayment: false,
  projectName: null,
  projectHow: null,
  projectOptions: [],
  nextNumber: 'FV/12/12/2026',
  warnings: ['Nie znam NIP-u nabywcy – odpisz *NIP 1234567890* albo uzupełnij go w aplikacji przed wystawieniem.'],
  link: 'https://example.test/invoices/sales/inv-1',
}

const createProtocolDraft = vi.fn(async () => ({ invoiceId: 'inv-1', summary }))
const issueProtocolInvoice = vi.fn(async () => ({
  ok: true,
  number: 'FV/12/12/2026',
  message: '✅ Wystawiono fakturę *FV/12/12/2026*',
}))
const setDraftBuyerId = vi.fn(async () => ({ ok: true }))
vi.mock('@/lib/invoicing/protocol-draft', () => ({
  createProtocolDraft: (...a: unknown[]) => createProtocolDraft(...(a as [])),
  issueProtocolInvoice: (...a: unknown[]) => issueProtocolInvoice(...(a as [])),
  setDraftBuyerId: (...a: unknown[]) => setDraftBuyerId(...(a as [])),
  draftSummary: async () => ({ ...summary, buyerName: 'X SPÓŁKA Z O.O.', buyerNip: null, warnings: [] }),
  deleteProtocolDraft: async () => true,
  setDraftProject: async () => ({ ok: true }),
  updateProtocolDraft: async () => ({ ok: true }),
  attachProtocolToInvoice: async () => ({ error: 'x' }),
  invoiceNumberFromText: () => null,
}))

import { normalizeText } from '@/lib/whatsapp/router'
import { isInvoiceRequest } from '@/lib/si-msk/invoice-request'
import { invoiceIssuerCompany } from '@/lib/whatsapp/invoice-issuer'
import { invoiceDraftTool, newDraftState } from '@/lib/si-msk/invoice-draft'
import { protocolReplyAction } from '@/lib/whatsapp/actions/protocol'
import type { WaContext } from '@/lib/whatsapp/router'

const REQUEST = 'Виставити від Goldfish рахунок для ТОВ Ромашка за консультації, 5000 нетто, термін оплати 14 днів'
const companies = [
  { id: 'c-main', name: 'Fachowcy sp. z o.o.', role: 'owner', permissions: ['invoices'] },
  { id: 'c-gold', name: 'Goldfish sp. z o.o.', role: 'owner', permissions: ['invoices'] },
]
const ctx = (text: string): WaContext =>
  ({
    text,
    normalized: normalizeText(text),
    media: [],
    phone: '+380501002000',
    messageId: null,
    user: { id: 'u1', name: 'Jan Nowak', email: 'jan@example.test' },
    company: { id: 'c-gold', name: 'Goldfish sp. z o.o.', nip: '5260250274' },
    role: 'owner',
    permissions: ['invoices'],
    companies,
  }) as unknown as WaContext

describe('faktura przez WhatsApp – cały proces', () => {
  beforeEach(() => {
    for (const k of Object.keys(db)) delete db[k]
    vi.clearAllMocks()
  })

  it('rozpoznaje prośbę i firmę wystawcy z kontekstu („від Goldfish”)', () => {
    const n = normalizeText(REQUEST)
    expect(isInvoiceRequest(n)).toBe(true)
    expect(invoiceIssuerCompany(n, companies, 'Jan Nowak')?.id).toBe('c-gold')
  })

  it('prośba → szkic z kwotą, terminem i oczekującym potwierdzeniem → NIP → ТАК wystawia raz', async () => {
    const state = newDraftState()
    const t = invoiceDraftTool({
      companyId: 'c-gold',
      companyName: 'Goldfish sp. z o.o.',
      companyNip: '5260250274',
      userId: 'u1',
      phone: '+380501002000',
      state,
    })
    const out = await (t as unknown as { execute: (a: unknown, o: unknown) => Promise<string> }).execute(
      {
        faktury: [
          { nabywca_nazwa: 'ТОВ Ромашка', pozycje: [{ nazwa: 'Консультації', wartosc_netto: 5000 }], termin_dni: 14 },
        ],
        firma_wystawcy: 'Goldfish',
      },
      { toolCallId: '1', messages: [] },
    )
    // szkic z danymi z prośby
    const call = createProtocolDraft.mock.calls[0] as unknown as [
      { reading: { items: { net: number }[] }; overrides: { dueDays: number }; via: string },
    ]
    expect(call[0].reading.items[0].net).toBe(5000)
    expect(call[0].overrides.dueDays).toBe(14)
    expect(call[0].via).toBe('whatsapp')
    // podsumowanie przed wystawieniem, z prośbą o brakujący NIP
    expect(out).toContain('*Чернетка рахунку*')
    expect(out).toContain('*ТАК*')
    expect(out).not.toContain('KSeF')
    expect(out).toContain('*КОД 12345678*')
    expect(db.whatsapp_pending_invoices).toHaveLength(1)

    // brakujący NIP w odpowiedzi
    const nip = await protocolReplyAction.handle(ctx('КОД 31333534'))
    expect(setDraftBuyerId).toHaveBeenCalledWith('inv-1', '31333534')
    expect(nip?.reply).toContain('Чернетка рахунку з акту')

    // TAK → wystawienie w tle z KSeF
    const yes = await protocolReplyAction.handle(ctx('Так'))
    expect(yes?.reply).toContain('Виставляю')
    expect(await yes?.background?.()).toContain('FV/12/12/2026')
    expect(issueProtocolInvoice).toHaveBeenCalledTimes(1)
    // UA: bez KSeF
    expect((issueProtocolInvoice.mock.calls[0] as unknown[])[1]).toMatchObject({ ksef: false })

    // drugie TAK nie wystawia drugiej faktury
    const again = await protocolReplyAction.handle(ctx('ТАК'))
    expect(again).toBeNull()
    expect(issueProtocolInvoice).toHaveBeenCalledTimes(1)
  })

  it('ta sama wiadomość przetworzona drugi raz w jednej odpowiedzi nie tworzy drugiego szkicu', async () => {
    const state = newDraftState()
    const t = invoiceDraftTool({
      companyId: 'c-gold',
      companyName: 'Goldfish sp. z o.o.',
      companyNip: null,
      userId: 'u1',
      phone: '+380501002000',
      state,
    }) as unknown as {
      execute: (a: unknown, o: unknown) => Promise<string>
    }
    const args = { faktury: [{ nabywca_nazwa: 'X', pozycje: [{ nazwa: 'Doradztwo', wartosc_netto: 5000 }] }] }
    await t.execute(args, { toolCallId: '1', messages: [] })
    const second = await t.execute(args, { toolCallId: '2', messages: [] })
    expect(second).toContain('już powstały')
    expect(createProtocolDraft).toHaveBeenCalledTimes(1)
  })

  it('wystawca inny niż firma rozmowy → bez szkicu, prośba o właściwą firmę', async () => {
    const t = invoiceDraftTool({
      companyId: 'c-main',
      companyName: 'Fachowcy sp. z o.o.',
      companyNip: null,
      userId: 'u1',
      phone: '+380501002000',
      state: newDraftState(),
    }) as unknown as {
      execute: (a: unknown, o: unknown) => Promise<string>
    }
    const out = await t.execute(
      {
        faktury: [{ nabywca_nazwa: 'X', pozycje: [{ nazwa: 'Doradztwo', wartosc_netto: 5000 }] }],
        firma_wystawcy: 'Goldfish',
      },
      { toolCallId: '1', messages: [] },
    )
    expect(out).toContain('Nie twórz szkicu')
    expect(createProtocolDraft).not.toHaveBeenCalled()
  })
})
