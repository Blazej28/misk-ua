import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

// Paczka 1 po audycie z 22.12.2026: dokumenty bez kwot, awaria źródeł i samonaliczenie VAT w zamknięciu miesiąca

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/jpk/vat-register', async original => ({
  ...(await original<object>()),
  buildVatRegister: async () => ({
    sales: [
      { source: 'app', id: 's1', doc_number: 'FV 1', counterparty_name: 'K', k: { K_19: 1000, K_20: 230 } },
      { source: 'ksef', id: 'z1', doc_number: 'INV', counterparty_name: 'G', k: { K_29: 900, K_30: 207 } },
    ],
    purchases: [{ source: 'ksef', id: 'z1', doc_number: 'INV', counterparty_name: 'G', k: { K_42: 900, K_43: 207 } }],
    taxDue: 437,
    taxDeductible: 207,
    warnings: [],
  }),
}))

import { closingStepsFor } from '@/lib/closing/steps-server'
import { computeMonthState } from '@/lib/closing/state'
import { diffItems, withOldSelfCharge } from '@/lib/closing/check'
import { myDay } from '@/lib/moj-dzien/server'

const C = '00000000-0000-4000-8000-0000000000c1'
const doc = (extra: object) => ({
  id: 'd1',
  company_id: C,
  document_type: 'cost_invoice',
  status: 'received',
  month: '2026-11',
  ai_net_amount: null,
  ...extra,
})

beforeEach(() => {
  db = new ChaosDb()
  db.tables.companies = [{ id: C, name: 'Firma', vat_payer: true, legal_form: 'spolka_zoo', tax_form: 'cit_9' }]
})

describe('komplet dokumentów', () => {
  const docsStep = async () => (await closingStepsFor(C, '2026-11', null)).steps.find(s => s.key === 'docs')!

  it('dokument bez odczytanych kwot zatrzymuje zamknięcie', async () => {
    db.tables.documents = [doc({})]
    expect(await docsStep()).toMatchObject({ state: 'todo', detail: 'Документи без розпізнаних сум: 1' })
  })
  it('odczytany, odrzucony i zastąpiony dokument nie zatrzymuje', async () => {
    db.tables.documents = [
      doc({ ai_net_amount: 100 }),
      doc({ id: 'd2', status: 'rejected' }),
      doc({ id: 'd3', superseded_at: '2026-11-20' }),
      doc({ id: 'd4', document_type: 'contract' }),
    ]
    expect((await docsStep()).state).toBe('done')
  })
})

describe('wynik miesiąca', () => {
  it.each(['companies', 'invoice_settings', 'documents', 'ksef_imported_invoices'])(
    'awaria %s to błąd, a nie pusty miesiąc',
    async table => {
      db.failWhen(o => o.table === table)
      await expect(computeMonthState(C, '2026-11')).rejects.toThrow()
    },
  )
  it('suma VAT z pozycji = VAT do zapłaty, także przy imporcie usług', async () => {
    const s = await computeMonthState(C, '2026-11')
    expect(Object.values(s.items).reduce((a, i) => a + i.vat, 0)).toBe(s.totals.vat_to_pay)
    expect(s.items['rc:z1'].vat).toBe(207)
    expect(s.items['ksef:z1'].vat).toBe(-207)
  })
  it('miesiąc zamknięty przed zmianą nie zgłasza samonaliczenia jako nowego dokumentu', async () => {
    const { items } = await computeMonthState(C, '2026-11')
    const { ['rc:z1']: _rc, ...old } = items
    expect(diffItems(withOldSelfCharge(old, items), items)).toEqual([])
  })
})

describe('Mój dzień', () => {
  it('mówi, czego nie udało się wczytać', async () => {
    expect((await myDay('u1', [C])).failed).toEqual([])
    db.failWhen(o => o.table === 'tax_obligations')
    expect((await myDay('u1', [C])).failed).toEqual(['podatki i ZUS'])
  })
})
