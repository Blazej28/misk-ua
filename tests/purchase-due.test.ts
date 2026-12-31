import { describe, expect, it } from 'vitest'
import {
  digestMessage,
  extractDueDate,
  groupBySeller,
  isDueSoon,
  remaining,
  sellerKey,
  whenLabel,
} from '@/lib/invoicing/purchase-due-core'

const xml = (terms: string[]) =>
  `<Faktura><Fa><Platnosc>${terms
    .map(
      t =>
        `<TerminPlatnosci>\n  <Termin>${t}</Termin>\n  <TerminOpis><Ilosc>14</Ilosc></TerminOpis>\n</TerminPlatnosci>`,
    )
    .join('')}<FormaPlatnosci>6</FormaPlatnosci></Platnosc></Fa></Faktura>`

describe('extractDueDate', () => {
  it('reads the term from FA XML', () => {
    expect(extractDueDate(xml(['2026-12-09']))).toBe('2026-12-09')
  })
  it('takes the earliest of several terms', () => {
    expect(extractDueDate(xml(['2026-12-20', '2026-12-05']))).toBe('2026-12-05')
  })
  it('handles namespace prefixes', () => {
    expect(
      extractDueDate(
        '<ns:Faktura xmlns:ns="x"><ns:Fa><ns:Platnosc><ns:TerminPlatnosci><ns:Termin>2026-11-30</ns:Termin></ns:TerminPlatnosci></ns:Platnosc></ns:Fa></ns:Faktura>',
      ),
    ).toBe('2026-11-30')
  })
  it('returns null without a term', () => {
    expect(extractDueDate('<Faktura><Platnosc><Zaplacono>1</Zaplacono></Platnosc></Faktura>')).toBeNull()
    expect(extractDueDate(null)).toBeNull()
  })
})

describe('window and labels', () => {
  const today = '2026-11-23'
  it('includes 7 days before and overdue, not further', () => {
    expect(isDueSoon('2026-11-30', today)).toBe(true)
    expect(isDueSoon('2026-12-01', today)).toBe(false)
    expect(isDueSoon('2026-11-23', today)).toBe(true)
    expect(isDueSoon('2026-11-10', today)).toBe(true)
    expect(isDueSoon(null, today)).toBe(false)
  })
  it('describes when', () => {
    expect(whenLabel('2026-11-23', today)).toBe('dziś')
    expect(whenLabel('2026-11-24', today)).toBe('jutro')
    expect(whenLabel('2026-11-28', today)).toBe('za 5 dni')
    expect(whenLabel('2026-11-20', today)).toBe('3 dni po terminie')
  })
})

describe('grouping by seller', () => {
  const invs = [
    {
      id: '1',
      invoice_number: 'FV/2',
      seller_name: 'Zeta',
      seller_nip: '111-111-11-11',
      gross_amount: 100,
      due_date: '2026-11-27',
    },
    {
      id: '2',
      invoice_number: 'FV/1',
      seller_name: 'Alfa',
      seller_nip: '2222222222',
      gross_amount: 50,
      paid_amount: 20,
      due_date: '2026-11-25',
    },
    {
      id: '3',
      invoice_number: 'FV/3',
      seller_name: 'ZETA sp. z o.o.',
      seller_nip: '1111111111',
      gross_amount: 200,
      due_date: '2026-11-24',
    },
  ]
  it('groups by NIP, sorts sellers alphabetically and invoices by term', () => {
    const g = groupBySeller(invs)
    expect(g.map(x => x.name)).toEqual(['Alfa', 'Zeta'])
    expect(g[1].invoices.map(i => i.id)).toEqual(['3', '1'])
    expect(g[1].total).toBe(300)
    expect(g[1].earliest).toBe('2026-11-24')
    expect(g[0].total).toBe(30)
  })
  it('seller key and remaining', () => {
    expect(sellerKey({ seller_nip: 'PL 111-111-11-11' })).toBe('1111111111')
    expect(sellerKey({ seller_name: ' Firma ' })).toBe('firma')
    expect(remaining({ gross_amount: 100, paid_amount: 150 })).toBe(0)
  })
  it('builds one digest message', () => {
    const m = digestMessage(
      [
        ...invs,
        {
          id: '4',
          invoice_number: 'X',
          seller_name: 'Alfa',
          seller_nip: '2222222222',
          gross_amount: 10,
          due_date: '2026-11-20',
        },
      ],
      '2026-11-23',
    )
    expect(m.title).toBe('Do zapłaty: 4 faktury, 340,00 грн (po terminie: 1)')
    expect(m.body.split('\n')[0]).toContain('Alfa: X 10,00 грн, termin 20.11 (3 dni po terminie); FV/1 30,00 грн')
    expect(m.sellers).toBe(2)
  })
})
