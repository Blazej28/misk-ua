import { describe, expect, it } from 'vitest'
import {
  invoiceItemsForProtocol,
  invoiceScope,
  limitToAssigned,
  mergeClientInvoices,
} from '@/lib/invoicing/writer-invoices-core'
import { cleanWriterDefaults } from '@/lib/invoicing/site-protocols'

const row = (over: Record<string, unknown>) => ({
  id: 'a',
  number: 'F/1',
  ksef_number: null,
  issue_date: '2026-11-30',
  net_total: 100,
  currency: 'PLN',
  correction: false,
  title: null,
  project_id: null,
  ...over,
})

describe('faktury zleceniodawcy u protokolanta', () => {
  it('ta sama faktura z MiSK i z KSeF jest raz, z projektem z MiSK i opisem z KSeF', () => {
    const r = mergeClientInvoices(
      [row({ id: 's1', ksef_number: 'K1', project_id: 'p1' })],
      [
        row({ id: 'k1', ksef_number: 'K1', title: 'Płytki' }),
        row({ id: 'k2', number: 'F/2', ksef_number: 'K2', issue_date: '2026-10-30' }),
      ],
      new Map([['p1', 'Kompas']]),
    )
    expect(r.map(x => x.id)).toEqual(['s1', 'k2'])
    expect(r[0]).toMatchObject({ project_name: 'Kompas', title: 'Płytki' })
  })

  it('nie zdradza projektu, którego protokolant nie widzi', () => {
    const [r] = mergeClientInvoices([row({ project_id: 'obcy' })], [], new Map([['p1', 'Kompas']]))
    expect(r.project_id).toBeNull()
    expect(r.project_name).toBeNull()
  })

  it('pozycje do protokołu: stawka netto, pusta ilość, bez pozycji „przed korektą”', () => {
    expect(
      invoiceItemsForProtocol([
        { name: 'Płytki', unit: 'm2', quantity: 10, unit_price: 123, net: 1000 },
        { name: 'Zabudowa', unit: 'kpl.', quantity: 1, unit_price: 48000, net: 48000 },
        { name: 'Stare', unit: 'm2', quantity: 1, unit_price: 1, net: 1, is_before: true },
      ]),
    ).toEqual([
      { name: 'Płytki', unit: 'm2', quantity: '', unit_price: 100 },
      { name: 'Zabudowa', unit: 'kpl', quantity: '', unit_price: '' },
    ])
  })

  it('zakres „przypisane projekty”: bez innych projektów i bez faktur bez projektu, ale z fakturami do własnych protokołów', () => {
    const all = mergeClientInvoices(
      [
        row({ id: 's1', number: 'F/1', ksef_number: 'K1', project_id: 'p1' }),
        row({ id: 's2', number: 'F/2', project_id: 'p2' }),
        row({ id: 's3', number: 'F/3' }),
        row({ id: 's4', number: 'F/4', ksef_number: 'K4' }),
      ],
      [row({ id: 'k4', number: 'F/4', ksef_number: 'K4' })],
      new Map([
        ['p1', 'Kompas'],
        ['p2', 'Chwarzno'],
      ]),
    )
    const mine = limitToAssigned(all, new Set(['p1']), new Set(['k4']))
    expect(mine.map(r => r.id).sort()).toEqual(['s1', 's4'])
    expect(limitToAssigned(all, new Set(), new Set())).toEqual([])
  })

  it('podgląd jest domyślnie wyłączony i wymaga NIP-u zleceniodawcy', () => {
    const scope = (d: Record<string, unknown>) => invoiceScope(cleanWriterDefaults(d))
    expect(scope({ client_nip: '5881835539' })).toBeNull()
    expect(scope({ client_nip: '5881835539', show_invoices: 'x' })).toBeNull()
    expect(scope({ show_invoices: 'all' })).toBeNull()
    expect(scope({ client_nip: '5881835539', show_invoices: 'projects' })).toBe('projects')
    expect(scope({ client_nip: '5881835539', show_invoices: 'all' })).toBe('all')
  })
})
