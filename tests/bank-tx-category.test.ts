import { describe, expect, it } from 'vitest'
import { txCategory } from '@/lib/bank/tx-category'

const tx = (amount: number, title: string, extra: Record<string, unknown> = {}) => ({
  amount,
  title,
  counterparty_name: 'Kontrahent',
  ...extra,
})

describe('kategorie operacji w historii rachunku', () => {
  it('zwrot za fakturę to zwrot, nie klient', () => {
    expect(txCategory(tx(27, 'ZWROT ZA FMPP/42/10/2025 CZ.4 TRANSFER-IN'))).toBe('refund')
  })
  it('przelew własny wygrywa z numerem faktury', () => {
    expect(txCategory(tx(10337.05, 'FMPP/92/10/2026 TRANSFER-IN', { transfer_kind: 'own' }))).toBe('transfer')
  })
  it('faktura w tytule: wydatek = dostawca, wpływ = klient', () => {
    expect(txCategory(tx(-10000, 'FAKTURA VAT 01/12/2026 CZ. 1 TRANSFER'))).toBe('supplier')
    expect(txCategory(tx(500, 'FV 12/2026'))).toBe('customer')
  })
  it('rozliczona faktura zakupowa = dostawca', () => {
    expect(
      txCategory(
        tx(-100, 'przelew', { payments: [{ invoice_id: null, ksef_invoice_id: 'x', amount: 100, purchase: true }] }),
      ),
    ).toBe('supplier')
  })
  it('wynagrodzenie, honorarium, ZUS, karta, opłata', () => {
    expect(txCategory(tx(-5000, 'WYNAGRODZENIE ZA 11/2026'))).toBe('salary')
    expect(txCategory(tx(-2000, 'HONORARIUM ZA LISTOPAD'))).toBe('fee')
    expect(txCategory(tx(-1600, 'ZUS 11/2026', { counterparty_name: 'ZAKŁAD UBEZPIECZEŃ SPOŁECZNYCH' }))).toBe('tax')
    expect(txCategory(tx(-49.99, 'FACEBK *ADS 1234'))).toBe('card')
    expect(txCategory(tx(-10, 'OPŁATA ZA PRZELEW', { counterparty_name: '' }))).toBe('bank_fee')
  })
  it('typ opisu klienta ustala kategorię', () => {
    expect(txCategory(tx(-300, 'FV 1/2026'), 'private')).toBe('private')
    expect(txCategory(tx(-300, 'FV 1/2026'), 'question')).toBe('supplier')
  })
  it('bez rozpoznania: inne wpływy / wydatki', () => {
    expect(txCategory(tx(10, 'cokolwiek'))).toBe('other_in')
    expect(txCategory(tx(-10, 'cokolwiek'))).toBe('other_out')
  })
})

describe('kategorie – teksty UA', () => {
  it('зарплата, ЄСВ, повернення', () => {
    expect(txCategory(tx(-20000, 'Заробітна плата за листопад 2026'))).toBe('salary')
    expect(txCategory(tx(-1760, 'ЄСВ за 4 квартал', { counterparty_name: 'ГУ ДПС у м. Києві' }))).toBe('tax')
    expect(txCategory(tx(500, 'Повернення помилково перерахованих коштів'))).toBe('refund')
    expect(txCategory(tx(-12000, 'Оплата згідно рах. № 15 від 01.12.2026'))).toBe('supplier')
  })
})
