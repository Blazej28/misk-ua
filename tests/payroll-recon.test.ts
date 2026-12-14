import { describe, expect, it } from 'vitest'
import {
  cellDate,
  cellNumber,
  nameFromAccount,
  parseLedger,
  periodFromDoc,
  periodFromText,
  reconcileAll,
  reconcilePerson,
  type ReconPersonInput,
} from '@/lib/hr/payroll-recon/core'
import { demandLetterHtml, reconSheetRows } from '@/lib/hr/payroll-recon/export'
import { LEDGER } from '@/lib/hr/payroll-recon/texts'

// Wyłącznie fikcyjne osoby i kwoty.
const due = (id: string, period: string, date: string, amount: number, deductions = 0) => ({
  id,
  period,
  date,
  label: `LP/${period}`,
  due: amount,
  deductions,
})
const pay = (id: string, date: string, amount: number, title = '') => ({ id, date, amount, title, source: 'wyciąg' })

describe('periodFromText', () => {
  it('czyta miesiąc z tytułu przelewu', () => {
    expect(periodFromText('WYNAGRODZENIE ZA 07/2026', '2026-08-10')).toBe('2026-07')
    expect(periodFromText('zlecenie 2026-03', '2026-04-10')).toBe('2026-03')
    expect(periodFromText('wypłata sierpień 2026', '2026-09-10')).toBe('2026-08')
    expect(periodFromText('za grudzień', '2027-01-10')).toBe('2026-12')
    expect(periodFromText('zaliczka', '2026-01-10')).toBeNull()
  })
  it('nie myli daty dziennej z miesiącem', () => {
    expect(periodFromText('przelew 10.08.2026', '2026-08-10')).toBe('2026-08')
  })
})

describe('reconcilePerson', () => {
  it('ta sama kwota łączy się z listą także w innym miesiącu', () => {
    const r = reconcilePerson({
      key: 'a',
      name: 'Jan Testowy',
      dues: [due('l1', '2026-01', '2026-01-31', 3000), due('l2', '2026-02', '2026-02-28', 2500)],
      payments: [pay('p1', '2026-03-05', 2500), pay('p2', '2026-02-10', 3000)],
    })
    expect(r.diff).toBe(0)
    expect(r.lists.map(l => l.payments[0].how)).toEqual(['exact', 'exact'])
    expect(r.lists[1].payments[0].id).toBe('p1')
  })

  it('zaliczka i reszta rozkładają się na najstarszą niedopłaconą listę, nadwyżka bez listy', () => {
    const r = reconcilePerson({
      key: 'b',
      name: 'Anna Przykładowa',
      dues: [due('l1', '2026-05', '2026-05-31', 4000, 500)],
      payments: [pay('p1', '2026-05-20', 1000), pay('p2', '2026-06-05', 2800)],
    })
    expect(r.net).toBe(3500)
    expect(r.lists[0].paid).toBe(3500)
    expect(r.unassigned).toEqual([expect.objectContaining({ id: 'p2', amount: 300, reason: 'surplus' })])
    expect(r.diff).toBe(300)
  })

  it('miesiąc z tytułu bez listy = wypłata bez listy z powodem', () => {
    const r = reconcilePerson({
      key: 'c',
      name: 'Piotr Fikcyjny',
      dues: [due('l1', '2026-04', '2026-04-30', 1500)],
      payments: [pay('p1', '2026-05-10', 1500, 'ZA 04/2026'), pay('p2', '2026-06-10', 900, 'ZA 05/2026')],
    })
    expect(r.lists[0].diff).toBe(0)
    expect(r.unassigned[0]).toMatchObject({ reason: 'no_list', period: '2026-05', amount: 900 })
  })

  it('wpłata od osoby zmniejsza wypłacone', () => {
    const r = reconcilePerson({
      key: 'd',
      name: 'Ewa Wzorcowa',
      dues: [due('l1', '2026-04', '2026-04-30', 1000)],
      payments: [pay('p1', '2026-05-10', 1200), pay('p2', '2026-05-20', -200)],
    })
    expect(r.diff).toBe(0)
    expect(r.unassigned.find(u => u.reason === 'refund')?.amount).toBe(-200)
  })
})

describe('reconcileAll', () => {
  it('sumuje nadpłaty i niedopłaty', () => {
    const people: ReconPersonInput[] = [
      {
        key: 'x',
        name: 'Osoba A',
        dues: [due('l', '2026-01', '2026-01-31', 100)],
        payments: [pay('p', '2026-02-01', 150)],
      },
      {
        key: 'y',
        name: 'Osoba B',
        dues: [due('l', '2026-01', '2026-01-31', 100)],
        payments: [pay('p', '2026-02-01', 80)],
      },
      {
        key: 'z',
        name: 'Osoba C',
        dues: [due('l', '2026-01', '2026-01-31', 100)],
        payments: [pay('p', '2026-02-01', 100)],
      },
    ]
    const r = reconcileAll(people)
    expect(r.totals).toMatchObject({ people: 3, overpaidPeople: 1, overpaid: 50, underpaidPeople: 1, underpaid: -20 })
    expect(r.people[0].key).toBe('x')
  })
})

describe('odczyt wydruku konta 231', () => {
  it('pomocnicze', () => {
    expect(cellNumber('1 234,50')).toBe(1234.5)
    expect(cellNumber('2500.4')).toBe(2500.4)
    expect(cellNumber('abc')).toBeNull()
    expect(cellDate('5.07.2026')).toBe('2026-07-05')
    expect(cellDate(46208)).toBe('2026-07-05')
    expect(periodFromDoc('L1/07/2026/*')).toBe('2026-07')
    expect(periodFromDoc('LP/2026/03/1')).toBe('2026-03')
    expect(nameFromAccount('231-1-TESTOWY_JAN')).toBe('Testowy Jan')
  })

  it('eksport „Zapisy księgowe” bez nagłówków: lista z dziennika płac, wypłaty z banku', () => {
    const rows = [
      ['Zapisy księgowe'],
      [
        '1 a',
        'PŁACE/1',
        '31.01.2026',
        'L1/01/2026/*',
        '231-1-TESTOWY_JAN',
        'TESTOWY',
        '404-2-1',
        null,
        '3000.00',
        'x',
        'lista',
        'a',
      ],
      [
        '2 a',
        'PŁACE/1',
        '31.01.2026',
        'L1/01/2026/*',
        '231-1-TESTOWY_JAN',
        'TESTOWY',
        null,
        '400',
        null,
        'x',
        'ZUS',
        'a',
      ],
      [
        '3 a',
        'BANK/7',
        '10.02.2026',
        'WB/2/2026',
        '231-1-TESTOWY_JAN',
        'TESTOWY',
        null,
        '2600',
        null,
        'x',
        'wynagrodzenie 01/2026',
        'a',
      ],
      [
        '4 a',
        'BANK/9',
        '12.03.2026',
        'WB/3/2026',
        '231-1-TESTOWY_JAN',
        'TESTOWY',
        null,
        '100',
        null,
        'x',
        'zaliczka',
        'a',
      ],
      ['5 a', 'BANK/9', '12.03.2026', 'WB/3/2026', '201-1-DOSTAWCA', 'X', null, '999', null, 'x', 'faktura', 'a'],
    ]
    const p = parseLedger(rows)
    expect(p.rows).toBe(4)
    expect(p.people).toHaveLength(1)
    const [person] = p.people
    expect(person.name).toBe('Testowy Jan')
    expect(person.dues).toEqual([
      expect.objectContaining({ period: '2026-01', due: 3000, deductions: 400, kind: '404-2-1' }),
    ])
    expect(person.payments.map(x => x.amount)).toEqual([2600, 100])
    const r = reconcileAll(p.people)
    expect(r.people[0].diff).toBe(100)
    expect(r.people[0].lists[0].payments[0].how).toBe('exact')
  })

  it('wydruk z nagłówkami', () => {
    const rows = [
      ['Data', 'Dokument', 'Konto', 'Opis', 'Konto przeciw.', 'Kwota Wn', 'Kwota Ma'],
      ['2026-02-28', 'LP/2026/02/1', '231-2-WZORCOWA_EWA', 'lista', '404-1-1', '', '5 000,00'],
      ['2026-03-10', 'WB/3', '231-2-WZORCOWA_EWA', 'pensja 02/2026', '130', '5 000,00', ''],
    ]
    const r = reconcileAll(parseLedger(rows).people)
    expect(r.people[0]).toMatchObject({ name: 'Wzorcowa Ewa', due: 5000, paid: 5000, diff: 0 })
  })

  it('konto krajowe 661', () => {
    const rows = [
      ['Дата', 'Документ', 'Рахунок', 'Опис', 'Кор. рахунок', 'Дт', 'Кт'],
      ['31.01.2026', 'MZ/2026/01', '661-1-TESTOVY_JAN', 'mzda', '23', '', '1000'],
      ['10.02.2026', 'B/2', '661-1-TESTOVY_JAN', 'mzda 01/2026', '221', '1000', ''],
    ]
    const r = reconcileAll(parseLedger(rows, LEDGER).people)
    expect(r.people[0]).toMatchObject({ due: 1000, paid: 1000, diff: 0 })
  })

  it('bez kolumn konta i kwot – czytelny błąd', () => {
    expect(() =>
      parseLedger([
        ['a', 'b'],
        ['c', 'd'],
      ]),
    ).toThrow(/231/)
  })
})

describe('Excel i pismo', () => {
  const r = reconcileAll([
    {
      key: 'x',
      name: 'Jan <Testowy>',
      dues: [due('l', '2026-01', '2026-01-31', 1000)],
      payments: [pay('p', '2026-02-01', 1250, 'ZA 01/2026')],
    },
  ])
  it('arkusz ma osobę, listę i sumy', () => {
    const rows = reconSheetRows(r.people, r.totals, '01/2026')
    expect(rows.length).toBeGreaterThan(5)
    expect(JSON.stringify(rows)).toContain('LP/2026-01')
  })
  it('pismo ma kwotę nadpłaty i escapuje tekst', () => {
    const html = demandLetterHtml({
      person: r.people[0],
      company: { name: 'Firma Testowa' },
      place: 'Miasto',
      date: '2026-03-01',
      account: '',
      days: 14,
      consent: true,
    })
    expect(html).toContain('Jan &lt;Testowy&gt;')
    expect(html).toMatch(/250,00\s*грн/)
    expect(html).toContain('Заява')
  })
})
