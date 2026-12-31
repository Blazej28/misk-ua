import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/lib/tax/info-pdf-ai', () => ({ readTaxInfoPdf: vi.fn() }))

import {
  isFundingTransfer,
  obligationStatus,
  paymentState,
  pickObligation,
  taxPeriod,
  taxTxKind,
  taxTypesFor,
} from '@/lib/tax/match'

const tx = (
  title: string,
  amount: number,
  booking_date = '2026-10-28',
  counterparty_name = 'URZĄD SKARBOWY CENTRUM ROZLICZENIOWE',
) => ({
  id: title,
  title,
  amount,
  booking_date,
  counterparty_name,
})

describe('przelewy do US/ZUS', () => {
  it('rozpoznaje przelew do US i ZUS, pomija zwroty', () => {
    expect(taxTxKind(tx('N 6040226558 26M09 VAT-7', -64248))).toBe('podatek')
    expect(taxTxKind(tx('SIERPIEŃ CZ.1', -35000, '2026-09-15', 'ZUS'))).toBe('ZUS')
    expect(taxTxKind(tx('Zwrot z podatku PIT-4/2024', 83))).toBeNull()
    expect(taxTxKind(tx('Faktura 1/2026', -100, '2026-10-01', 'ABC sp. z o.o.'))).toBeNull()
  })

  it('czyta okres z mikrorachunku, nazwy miesiąca albo bierze poprzedni miesiąc', () => {
    expect(taxPeriod(tx('N 6040226558 26M09 CIT-8 (PRZELEW US VAT)', -1))).toEqual({ month: '2026-09', guessed: false })
    expect(taxPeriod(tx('VAT-7K 26K03', -1))).toEqual({ month: '2026-09', guessed: false })
    expect(taxPeriod(tx('SKLADKI ZUS ZA SIERPIEŃ', -1, '2026-09-14')).month).toBe('2026-08')
    expect(taxPeriod(tx('ZA GRUDZIEŃ', -1, '2027-01-15')).month).toBe('2026-12')
    expect(taxPeriod(tx('SKŁADKI ZUS I ZDROWOTNE', -1, '2026-10-15'))).toEqual({ month: '2026-09', guessed: true })
  })

  it('typ z symbolu formularza', () => {
    expect(taxTypesFor(tx('N 6040226558 26M09 CIT-8 39 1010 (PRZELEW US VAT)', -11340))[0]).toBe('CIT')
    expect(taxTypesFor(tx('N 6040226558 26M09 VAT-7', -1))[0]).toBe('VAT')
    expect(taxTypesFor(tx('N 6040226558 26M09 PIT-4R', -1)).slice(0, 2)).toEqual(['PIT4', 'PIT'])
    expect(taxTypesFor(tx('SIERPIEŃ CZ.1', -1, '2026-09-15', 'ZUS'))[0]).toBe('ZUS')
  })

  const obs = [
    { id: 'vat', month: '2026-09', tax_type: 'VAT', amount: 64248, paid_amount: 0, sent_at: '2026-10-10' },
    { id: 'cit', month: '2026-09', tax_type: 'CIT', amount: 11340, paid_amount: 0, sent_at: '2026-10-10' },
    { id: 'draft', month: '2026-09', tax_type: 'PIT', amount: 500, paid_amount: 0, sent_at: null },
  ]

  it('dopasowuje po typie i okresie; dokładna kwota wygrywa nawet przy sprzecznym tytule', () => {
    expect(pickObligation(tx('N 6040226558 26M09 VAT-7', -64248), obs)?.id).toBe('vat')
    expect(pickObligation(tx('N 6040226558 26M09 CIT-8 (PRZELEW US VAT)', -11340), obs)?.id).toBe('cit')
  })

  it('nie dopasowuje szkiców ani innych okresów (brak informacji od księgowej)', () => {
    expect(pickObligation(tx('N 6040226558 26M09 PIT-5L', -500), obs)).toBeNull()
    expect(pickObligation(tx('N 6040226558 26M08 VAT-7', -64248), obs)).toBeNull()
  })

  it('przeniesienie z rachunku VAT na główny z tytułem podatku nie jest zapłatą (liczy się przelew z głównego)', () => {
    const main = 'main'
    const vat = 'vat'
    const credits = [{ amount: 4204.46, booking_date: '2026-10-27', bank_account_id: main }]
    // -4 204,46 na rachunku VAT + 4 204,46 na głównym = przeniesienie
    expect(isFundingTransfer({ amount: -4204.46, booking_date: '2026-10-27', bank_account_id: vat }, credits)).toBe(
      true,
    )
    // przelew do US z rachunku głównego, na który wpłynęły te pieniądze, jest zapłatą
    expect(isFundingTransfer({ amount: -4204.46, booking_date: '2026-10-27', bank_account_id: main }, credits)).toBe(
      false,
    )
    // inna kwota albo zbyt odległa data – zapłata
    expect(isFundingTransfer({ amount: -64248, booking_date: '2026-10-27', bank_account_id: vat }, credits)).toBe(false)
    expect(isFundingTransfer({ amount: -4204.46, booking_date: '2026-11-05', bank_account_id: vat }, credits)).toBe(
      false,
    )
    // bez informacji o rachunku nie zgadujemy
    expect(isFundingTransfer({ amount: -4204.46, booking_date: '2026-10-27', bank_account_id: null }, credits)).toBe(
      false,
    )
  })

  it('stan zapłaty: pełna, częściowa, nadpłata', () => {
    expect(paymentState(100, 0)).toBe('unpaid')
    expect(paymentState(100, 40)).toBe('partial')
    expect(paymentState(100, 100)).toBe('paid')
    expect(paymentState(100, 120)).toBe('overpaid')
    expect(paymentState(0, 0)).toBe('paid')
    expect(obligationStatus(100, 40, '2026-10-20', '2026-10-10')).toBe('partially_paid')
    expect(obligationStatus(100, 40, '2026-10-20', '2026-10-25')).toBe('overdue')
    expect(obligationStatus(100, 120, '2026-10-20')).toBe('paid')
  })
})

describe('migracja 024', () => {
  it('tworzy tabelę płatności z RLS i ma rollback', async () => {
    const fs = await import('fs')
    const sql = fs.readFileSync('scripts/024-rozliczenia-podatkowe.sql', 'utf8')
    const rb = fs.readFileSync('scripts/024-rozliczenia-podatkowe-ROLLBACK.sql', 'utf8')
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.tax_obligation_payments (')
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY')
    expect(sql).not.toMatch(/GRANT [^;]* TO (anon|authenticated)/)
    expect(rb).toContain('DROP TABLE IF EXISTS public.tax_obligation_payments;')
    for (const col of ['approved', 'sent_at', 'account_number']) expect(rb).toContain(`DROP COLUMN IF EXISTS ${col};`)
  })
})

import { parseTaxInfoLines, sameCompany, normalizePeriod, typeFromSymbol } from '@/lib/tax/info-pdf'

describe('informacja podatkowa od księgowej (PDF)', () => {
  // Tak model przepisuje dwa przykładowe dokumenty (FACHOWCY, 09/2026)
  const vat = `H|FACHOWCY Sp. z o.o.||09/2026|2026-10-26|Daria Polejowska
Z|podatek VAT|VAT-7|26M09|64248.00|2026-10-26|39 1010 0071 2222 6040 2265 5800|VAT-7`
  const cit = `H|FACHOWCY Sp. z o.o.||09/2026|Daria Polejowska
Z|podatek dochodowy CIT|CIT-8|26M09|11 340,00||39 1010 0071 2222 6040 2265 5800|CIT-8`

  it('odczytuje VAT z terminem i rachunkiem', () => {
    const r = parseTaxInfoLines(vat)
    expect(r.isTaxInfo).toBe(true)
    expect(r.period).toBe('2026-09')
    expect(r.author).toBe('Daria Polejowska')
    expect(r.items).toEqual([
      {
        tax_type: 'VAT',
        label: 'podatek VAT',
        symbol: 'VAT-7',
        period: '2026-09',
        amount: 64248,
        due_date: '2026-10-26',
        account_number: '39 1010 0071 2222 6040 2265 5800',
        title: 'VAT-7',
      },
    ])
  })

  it('CIT bez terminu dostaje 20. następnego miesiąca', () => {
    const r = parseTaxInfoLines(cit)
    expect(r.items[0]).toMatchObject({ tax_type: 'CIT', amount: 11340, due_date: '2026-10-20', period: '2026-09' })
    expect(r.author).toBe('Daria Polejowska')
  })

  it('odczytany dokument pasuje do przelewów z wyciągu', () => {
    const items = [...parseTaxInfoLines(vat).items, ...parseTaxInfoLines(cit).items]
    const obs = items.map(i => ({
      id: i.tax_type,
      month: i.period,
      tax_type: i.tax_type,
      amount: i.amount,
      paid_amount: 0,
      sent_at: 'x',
    }))
    const t = (title: string, amount: number) => ({
      id: title,
      title,
      amount,
      booking_date: '2026-10-27',
      counterparty_name: 'URZĄD SKARBOWY CENTRUM ROZLICZENIOWE',
    })
    expect(pickObligation(t('N 6040226558 26M09 VAT-7 39 1010 (PRZELEW US VAT)', -64248), obs)?.id).toBe('VAT')
    expect(pickObligation(t('N 6040226558 26M09 CIT-8 39 1010 (PRZELEW US VAT)', -11340), obs)?.id).toBe('CIT')
  })

  it('inne dokumenty i typy', () => {
    expect(parseTaxInfoLines('X').isTaxInfo).toBe(false)
    expect(typeFromSymbol('PIT-4R', 'zaliczka od wynagrodzeń')).toBe('PIT4')
    expect(typeFromSymbol('DRA', 'składki ZUS')).toBe('ZUS')
    expect(typeFromSymbol('PIT-5L', 'podatek dochodowy')).toBe('PIT')
    expect(normalizePeriod('09/2026')).toBe('2026-09')
  })

  it('rozpoznaje firmę po nazwie lub NIP', () => {
    expect(sameCompany({ company: 'FACHOWCY Sp. z o.o.', nip: null }, { name: 'Fachowcy spółka z o.o.' })).toBe(true)
    expect(sameCompany({ company: 'FACHOWCY Sp. z o.o.', nip: null }, { name: 'Inna Firma S.A.' })).toBe(false)
    expect(sameCompany({ company: 'X', nip: '6040226558' }, { name: 'Y', nip: '604-022-65-58' })).toBe(true)
  })
})

describe('informacja podatkowa dodana w „Moje dokumenty”', () => {
  it('rozpoznaje kandydata niezależnie od wybranego typu dokumentu', async () => {
    vi.mock('@/lib/tax/info-pdf-ai', () => ({ readTaxInfoPdf: vi.fn() }))
    const { looksLikeTaxInfo } = await import('@/lib/tax/import')
    expect(
      looksLikeTaxInfo({ mime: 'application/pdf', texts: ['informacja podatkowa 09.2026 CIT fachowcy.pdf'] }),
    ).toBe(true)
    expect(looksLikeTaxInfo({ mime: 'application/pdf', authority: 'us', texts: ['skan.pdf'] })).toBe(true)
    expect(looksLikeTaxInfo({ mime: 'application/pdf', kind: 'invoice', texts: ['FV 12/2026.pdf'] })).toBe(false)
    expect(looksLikeTaxInfo({ mime: 'image/jpeg', texts: ['informacja podatkowa.jpg'] })).toBe(false)
  })
})
