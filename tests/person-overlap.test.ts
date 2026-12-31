import { describe, expect, it } from 'vitest'
import {
  cleanAccount,
  detectDuplicates,
  detectInvoiceOverlaps,
  mergeMonths,
  nameMatches,
  skeleton,
  type HrPerson,
} from '@/lib/hr/person-overlap/core'

const olena: HrPerson = {
  kind: 'attendance',
  id: 'w1',
  first_name: 'Olena',
  last_name: 'Kovalenko',
  pesel: '92071512345',
  contract_type: 'civil_law',
}

describe('ta sama osoba w Kadrach i na fakturach', () => {
  it('zapisy imienia i nazwiska: łacinka, polski zapis, cyrylica', () => {
    expect(skeleton('Kowalenko')).toBe(skeleton('Kovalenko'))
    expect(skeleton('Коваленко')).toBe(skeleton('Kovalenko'))
    expect(skeleton('Ołena')).toBe(skeleton('Олена'))
    expect(skeleton('Mychajło')).toBe(skeleton('Mykhailo'))
    expect(nameMatches('KOVALENKO OLENA USŁUGI SPRZĄTANIA', 'Olena', 'Kovalenko')).toBe(true)
    expect(nameMatches('ФОП Коваленко Олена Іванівна', 'Olena', 'Kovalenko')).toBe(true)
    expect(nameMatches('Kovalenko Sp. z o.o.', 'Olena', 'Kovalenko')).toBe(false)
    expect(nameMatches('Anna Kowalska-Nowak', 'Anna', 'Nowak')).toBe(true)
  })

  it('wykrywa po nazwie (prawdopodobne) i po NIP / rachunku (pewne)', () => {
    const invoices = [
      {
        id: 'i1',
        seller_nip: '5260000000',
        seller_name: 'Olena Kovalenko',
        gross_amount: 3000,
        issue_date: '2026-10-31',
      },
      {
        id: 'i2',
        seller_nip: '5260000000',
        seller_name: 'Olena Kovalenko',
        gross_amount: 2500,
        issue_date: '2026-11-30',
      },
      { id: 'i3', seller_nip: '1111111111', seller_name: 'Orlen SA', gross_amount: 200 },
    ]
    const byName = detectInvoiceOverlaps({ people: [olena], invoices })
    expect(byName).toHaveLength(1)
    expect(byName[0]).toMatchObject({
      otherKey: 'nip:5260000000',
      kinds: ['name'],
      strength: 'likely',
      invoiceIds: ['i1', 'i2'],
      total: 5500,
      lastDate: '2026-11-30',
    })

    const withNip = detectInvoiceOverlaps({ people: [{ ...olena, nip: 'PL 526-000-00-00' }], invoices })
    expect(withNip[0].kinds).toEqual(['nip', 'name'])
    expect(withNip[0].strength).toBe('sure')

    // inna nazwa na fakturze, ale zapłacono na ten sam rachunek, na który idą wypłaty z Kadr
    const acc = '12 1020 1026 0000 0002 0123 4567'
    const r = detectInvoiceOverlaps({
      people: [olena],
      invoices: [{ id: 'i9', seller_nip: '9990001111', seller_name: 'OK Clean', gross_amount: 100 }],
      outgoing: [{ id: 't1', counterparty_name: 'KOVALENKO OLENA', counterparty_account: acc }],
      invoiceAccounts: new Map([['i9', ['PL12102010260000000201234567']]]),
    })
    expect(r[0].kinds).toEqual(['account'])
  })

  it('B2B wystawia faktury normalnie – bez ostrzeżenia', () => {
    const r = detectInvoiceOverlaps({
      people: [{ ...olena, contract_type: 'b2b' }],
      invoices: [{ id: 'i1', seller_nip: null, seller_name: 'Olena Kovalenko' }],
    })
    expect(r).toHaveLength(0)
  })

  it('duplikaty w Kadrach', () => {
    const d = detectDuplicates([
      olena,
      { ...olena, id: 'w2', first_name: 'Ołena', last_name: 'Kowalenko' },
      { kind: 'employee', id: 'e1', first_name: 'Olena', last_name: 'Kovalenko', pesel: '92071512345' },
      { kind: 'attendance', id: 'w3', first_name: 'Jan', last_name: 'Nowak', pesel: '80010112345' },
      { kind: 'attendance', id: 'w4', first_name: 'Jan', last_name: 'Nowak', pesel: '81010112345' },
    ])
    // w1–w2 (ta sama kartoteka); w1/w2–e1 to lista obecności + kadry płacowe (normalne); Jan Nowak – różne PESEL
    expect(d).toHaveLength(1)
    expect(d[0].kinds).toEqual(['pesel', 'name'])
  })

  it('rachunek i zestawienie miesięcy', () => {
    expect(cleanAccount('PL 12 1020 1026 0000 0002 0123 4567')).toBe('12102010260000000201234567')
    expect(
      mergeMonths(
        [{ period: '2026-10', amount: 3000 }],
        [
          { period: '2026-10', amount: 2500 },
          { period: '2026-11', amount: 1 },
        ],
      ),
    ).toEqual([
      { period: '2026-11', hr: 0, invoices: 1 },
      { period: '2026-10', hr: 3000, invoices: 2500 },
    ])
  })
})
