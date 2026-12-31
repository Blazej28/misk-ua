import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { templateVars } from '@/lib/invoicing/invoice-email'
import { amountDue, retentionHeld } from '@/lib/invoicing/payment-link'

/** Strona „Zapłać” z faktury: klient płaci tyle, ile naprawdę jest winien, i we właściwy sposób (runda 26.12.2026). */
const base = {
  kind: 'VAT',
  status: 'issued',
  number: 'FV/1/2026',
  currency: 'UAH',
  gross_total: 1230,
  vat_total: 230,
  paid_amount: 0,
  payment_status: 'unpaid',
  bank_account: 'UA213223130000026007233566001',
  payment_link: true,
  seller: { name: 'ТОВ «Проба»', nip: '14360570' },
}

describe('strona „Zapłać”', () => {
  it('po korekcie na minus prosi o kwotę po korekcie: strona czyta sumę korekt z bazy', () => {
    expect(amountDue({ ...base, corrections_total: -615 })).toBe(615)
    const page = fs.readFileSync('app/f/[token]/zaplac/page.tsx', 'utf8')
    for (const col of ['corrections_total', 'retention_amount', 'retention_due_date'])
      expect(page).toMatch(new RegExp(`'status, [^']*\\b${col}\\b`))
  })

  it('nie prosi o zatrzymaną kaucję przed dniem jej zwrotu', () => {
    const inv = { ...base, gross_total: 10_000, retention_amount: 1000, retention_due_date: '2029-12-31' }
    expect(amountDue(inv, '2027-01-02')).toBe(9000)
    expect(retentionHeld(inv, '2027-01-02')).toBe(1000)
    expect(amountDue({ ...inv, paid_amount: 9000, payment_status: 'partial' }, '2027-01-02')).toBe(0)
    expect(amountDue({ ...inv, paid_amount: 9000, payment_status: 'partial' }, '2029-12-31')).toBe(1000)
    expect(amountDue({ ...inv, retention_due_date: null }, '2027-01-02')).toBe(9000)
  })

  it('e-mail i przypomnienie podają tę samą kwotę co strona', async () => {
    const inv = { ...base, id: 'f', company_id: 'c', issue_date: '2026-12-20', due_date: '2027-01-05', buyer_name: 'K' }
    const vars = await templateVars(
      {
        ...inv,
        gross_total: 10_000,
        corrections_total: -500,
        retention_amount: 1000,
        retention_due_date: '2029-12-31',
      },
      'https://x.pl/f/t',
      '2027-01-10',
    )
    expect(vars.do_zaplaty.replace(/\s/g, ' ')).toBe('8 500,00 UAH')
  })
})
