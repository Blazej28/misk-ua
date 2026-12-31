import { describe, expect, it } from 'vitest'
import { csvPreamble, parseCsv } from '@/lib/bank/parse'
import { counterpartyAccountProblem } from '@/lib/bank/accounts'

describe('CSV, który nie jest wyciągiem', () => {
  it('odrzuca zestawienie faktur i kosztów', () => {
    const faktury =
      'Data wystawienia;Numer faktury;Kontrahent;NIP;Kwota netto;Kwota brutto\n2026-05-05;FV/1;Fundacja;1234567890;6000,00;6000,00'
    const r = parseCsv(faktury)
    expect(r.transactions).toHaveLength(0)
    expect(r.warnings[0]).toMatch(/zestawienie faktur/)
    const koszty = 'Data;Kwota;Kategoria\n2026-04-01;994,79;Paliwo'
    const k = parseCsv(koszty)
    expect(k.transactions).toHaveLength(0)
    expect(k.warnings[0]).toMatch(/tytułem przelewu/)
  })
  it('przyjmuje zwykły wyciąg i czyta rachunek i NIP z nagłówka', () => {
    const csv = [
      'Posiadacz: ACME sp. z o.o., NIP: 701-031-77-94',
      'Rachunek: PL61 1090 1014 0000 0712 1981 2874',
      '',
      'Data operacji;Tytuł;Nadawca/Odbiorca;Rachunek kontrahenta;Kwota',
      '2026-07-09;Faktura FV/1;Jan Kowalski;27114020040000300201355387;-247,04',
    ].join('\n')
    const r = parseCsv(csv)
    expect(r.transactions).toHaveLength(1)
    expect(r.transactions[0].amount).toBe(-247.04)
    expect(r.account).toBe('61109010140000071219812874')
    expect(r.ownerNip).toBe('7010317794')
  })
  it('csvPreamble bez danych', () => {
    expect(csvPreamble(['Historia rachunku'])).toEqual({ account: null, nip: null })
  })
})

describe('ostrzeżenie o rachunku kontrahenta', () => {
  it('nie ostrzega przy opłacie bankowej ani przy krótkich numerach', () => {
    expect(counterpartyAccountProblem('12345678901234567890123456', { bankFee: true })).toBeNull()
    expect(counterpartyAccountProblem('0000123456')).toBeNull()
    expect(counterpartyAccountProblem(null)).toBeNull()
  })
  it('ostrzega przy pełnym numerze z błędną sumą kontrolną', () => {
    expect(counterpartyAccountProblem('12345678901234567890123456')).toMatch(/suma kontrolna|sumą kontrolną|suma/i)
    expect(counterpartyAccountProblem('27114020040000300201355387')).toBeNull()
  })
})
