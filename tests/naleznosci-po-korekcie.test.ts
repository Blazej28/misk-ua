import { describe, expect, it } from 'vitest'
import { parseCsv, sideOf } from '@/lib/bank/parse'
import { rankCandidates, rankRefunds, type RefundTarget } from '@/lib/bank/matching'
import { summarizeReceivables } from '@/lib/client/receivables'
import { amountDue } from '@/lib/invoicing/payment-link'
import { paymentStatusFor, paymentSummary, toTarget } from '@/lib/invoicing/payments'

const target = (over: Record<string, unknown> = {}): RefundTarget =>
  toTarget('app', {
    id: 'f1',
    company_id: 'c',
    number: 'FV/15/12/2026',
    buyer_name: 'Alfa Serwis',
    currency: 'UAH',
    gross_total: 1217.7,
    corrections_total: -492,
    paid_amount: 0,
    status: 'issued',
    ...over,
  })

describe('kwota do zapłaty po korekcie na minus', () => {
  it('kafel należności, link do zapłaty i podsumowanie wpłat pokazują tę samą kwotę', () => {
    const row = {
      id: 'f1',
      status: 'issued',
      gross_total: 1217.7,
      corrections_total: -492,
      paid_amount: 0,
      payment_status: 'unpaid',
      currency: 'UAH',
    }
    expect(summarizeReceivables([row], '2026-12-23')).toMatchObject({ count: 1, total: 725.7 })
    expect(amountDue(row)).toBe(725.7)
    expect(paymentSummary(target())).toMatchObject({ gross: 1217.7, total: 725.7, remaining: 725.7 })
    expect(paymentStatusFor(1217.7, 725.7, -492)).toBe('paid')
    expect(paymentStatusFor(1217.7, 0, -1217.7)).toBe('unpaid')
  })

  it('kaucja i korekta: do zapłaty teraz bez kaucji, korekta do zera nie zostawia nic', () => {
    expect(paymentSummary(target({ retention_amount: 100 }))).toMatchObject({ dueNow: 625.7, remaining: 725.7 })
    expect(paymentSummary(target({ corrections_total: -1217.7 }))).toMatchObject({ remaining: 0, remainingNow: 0 })
  })

  it('przelew na kwotę po korekcie jest „kwotą zgodną”', () => {
    const tx = {
      amount: 725.7,
      currency: 'UAH',
      title: 'FV/15/12/2026',
      counterparty_name: 'Alfa Serwis',
      matched_amount: 0,
    }
    expect(rankCandidates(tx, [target()])[0]).toMatchObject({
      amount: 725.7,
      reasons: expect.arrayContaining(['kwota zgodna']),
    })
  })
})

describe('zwrot dla klienta', () => {
  const tx = (amount: number, title: string, name = 'Alfa Serwis') => ({
    amount,
    currency: 'UAH',
    title,
    counterparty_name: name,
    matched_amount: 0,
  })
  const paid = target({ paid_amount: 1217.7, payment_status: 'paid' })

  it('podpowiada fakturę po nadpłacie i nazwie oraz po numerze korekty', () => {
    expect(rankRefunds(tx(-492, 'zwrot'), [paid])[0]).toMatchObject({
      id: 'f1',
      amount: 492,
      remaining: 492,
      refund: true,
    })
    const byKor = { ...paid, buyer_name: 'Inna', correction_numbers: ['KOR/3/12/2026'] }
    expect(rankRefunds(tx(-492, 'zwrot do KOR/3/12/2026', ''), [byKor])[0].score).toBeGreaterThanOrEqual(90)
  })

  it('zwykły wydatek nie dostaje podpowiedzi zwrotu', () => {
    const settled = target({ corrections_total: 0, paid_amount: 1217.7 })
    expect(rankRefunds(tx(-492, 'paliwo', 'Stacja'), [paid, settled])).toEqual([])
    expect(rankRefunds(tx(-1217.7, 'przelew'), [settled])).toEqual([])
  })
})

describe('CSV: strona operacji w osobnej kolumnie', () => {
  const file = (column: string, rows: string[][]) =>
    parseCsv(['Data;Tytuł;Kwota;' + column, ...rows.map(r => r.join(';'))].join('\n'))
  const amounts = (column: string, minus: string, plus: string) =>
    file(column, [
      ['2026-12-01', 'paliwo', '77,00', minus],
      ['2026-12-02', 'wpłata', '100,00', plus],
    ]).transactions.map(t => t.amount)

  it.each([
    ['Wn/Ma', 'Wn', 'Ma'],
    ['Winien/Ma', 'Winien', 'Ma'],
    ['D/C', 'D', 'C'],
    ['Strona', 'Winien', 'Ma'],
    ['Obciążenie/Uznanie', 'Obciążenie', 'Uznanie'],
    ['Typ', 'Obciążenie', 'Uznanie'],
    ['Typ operacji', 'wydatek', 'wpływ'],
    ['Debit/Credit', 'DBIT', 'CRDT'],
  ])('%s', (column, minus, plus) => {
    expect(amounts(column, minus, plus)).toEqual([-77, 100])
  })

  it('nieznana wartość: operacja pominięta z ostrzeżeniem, nie zgadujemy', () => {
    const r = file('Wn/Ma', [
      ['2026-12-01', 'paliwo', '77,00', 'X'],
      ['2026-12-02', 'wpłata', '100,00', 'Ma'],
    ])
    expect(r.transactions.map(t => t.amount)).toEqual([100])
    expect(r.warnings.join(' ')).toContain('nie wiadomo, czy to wpływ, czy wydatek')
  })

  it('kwoty ze znakiem i opisowy „Typ operacji” zostają bez zmian', () => {
    expect(
      file('Typ operacji', [
        ['2026-12-01', 'karta', '-77,00', 'Płatność kartą'],
        ['2026-12-02', 'zwrot', '10,00', 'Wypłata anulowana'],
      ]).transactions.map(t => t.amount),
    ).toEqual([-77, 10])
    expect(file('Typ', [['2026-12-02', 'x', '10,00', 'Przelew']]).transactions[0].amount).toBe(10)
    expect(sideOf('Przelew')).toBeNull()
  })
})
