import { describe, expect, it } from 'vitest'
import { applySuggestion, contactRows, currentToken, mergeSuggestions } from '@/lib/mail/contacts-core'

describe('Poczta – podpowiedzi adresów', () => {
  it('zapamiętuje poprawne adresy bez duplikatów, własnych i automatów', () => {
    const rows = contactRows(
      [
        { name: 'Anna Nowak', address: 'Anna@Biuro.pl' },
        { address: 'anna@biuro.pl' },
        { address: 'ja@firma.pl' },
        { address: 'no-reply@bank.pl' },
        { address: 'zly-adres' },
        null,
      ],
      { exclude: ['JA@firma.pl'], skipAutomated: true },
    )
    expect(rows).toEqual([{ email: 'anna@biuro.pl', name: 'Anna Nowak' }])
  })
  it('podpowiada po początku adresu, domeny i nazwy; częściej używane wyżej', () => {
    const list = [
      { email: 'biuro@kolorachunkowe.pl', name: null, sent: 0 },
      { email: 'jan.kowalski@firma.pl', name: 'Jan Kowalski', sent: 3 },
      { email: 'bd4@op.pl', name: 'Błażej', sent: 5 },
    ]
    expect(mergeSuggestions([list], 'kolo').map(c => c.email)).toEqual(['biuro@kolorachunkowe.pl'])
    expect(mergeSuggestions([list], 'kowal').map(c => c.email)).toEqual(['jan.kowalski@firma.pl'])
    expect(mergeSuggestions([list], 'blaz').map(c => c.email)).toEqual(['bd4@op.pl'])
    expect(mergeSuggestions([list], '').map(c => c.email)[0]).toBe('bd4@op.pl')
  })
  it('wstawia wybrany adres w miejsce wpisywanego fragmentu', () => {
    expect(currentToken('a@b.pl, ann')).toEqual({ head: 'a@b.pl,', token: 'ann' })
    expect(applySuggestion('a@b.pl, ann', { email: 'anna@biuro.pl', name: 'Anna Nowak' })).toBe(
      'a@b.pl, Anna Nowak <anna@biuro.pl>, ',
    )
    expect(applySuggestion('bd', { email: 'bd4@op.pl', name: null })).toBe('bd4@op.pl, ')
  })
})
