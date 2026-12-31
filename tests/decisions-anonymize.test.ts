import { describe, expect, it } from 'vitest'
import { anonymizationProblems } from '@/lib/decisions/anonymize'

describe('anonymizationProblems – wiedza dla wszystkich firm', () => {
  it('przepuszcza ogólną regułę z progiem ustawowym', () => {
    expect(
      anonymizationProblems(
        'Przy przekroczeniu limitu 100 000 zł przychodu z najmu stawka rośnie do 12,5% od nadwyżki.',
        ['Alfa Bud sp. z o.o.'],
      ),
    ).toEqual([])
  })

  it('wykrywa nazwę firmy, NIP, kwotę co do grosza i datę zdarzenia', () => {
    const p = anonymizationProblems(
      'Alfa Bud (NIP 1234567890) zapłaciła 1 234,56 zł dnia 2026-03-15 za fakturę FV/12/2026.',
      ['Alfa Bud sp. z o.o.'],
    )
    expect(p).toEqual(
      expect.arrayContaining([
        'nazwa firmy lub kontrahenta',
        'NIP, PESEL albo inny długi numer',
        'kwota co do grosza',
        'data konkretnego zdarzenia (RRRR-MM-DD)',
        'numer dokumentu',
      ]),
    )
  })

  it('wykrywa e-mail i rachunek', () => {
    const p = anonymizationProblems('Kontakt jan@firma.pl, konto PL61 1090 1014 0000 0712 1981 2874')
    expect(p).toEqual(expect.arrayContaining(['adres e-mail', 'numer rachunku']))
  })
})
