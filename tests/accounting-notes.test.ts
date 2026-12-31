import { describe, it, expect } from 'vitest'
import { amountInWords, cleanNote, nextNoteNumber, noteTotal } from '@/lib/notes/core'

describe('noty księgowe', () => {
  it('numeracja osobno dla obciążeniowych i uznaniowych, w roku', () => {
    expect(nextNoteNumber(['NO/1/2026', 'NO/3/2026', 'NU/9/2026', 'NO/7/2025'], 'debit', 2026)).toBe('NO/4/2026')
    expect(nextNoteNumber(['NO/1/2026'], 'credit', 2026)).toBe('NU/1/2026')
  })
  it('suma i walidacja', () => {
    expect(
      noteTotal([
        { description: 'a', amount: 100.1 },
        { description: 'b', amount: 0.2 },
      ]),
    ).toBe(100.3)
    const bad = cleanNote({ kind: 'debit', issue_date: '2026-12-04', items: [] })
    expect('errors' in bad && bad.errors).toContain('Dodaj co najmniej jedną pozycję z kwotą')
    const ok = cleanNote({
      kind: 'debit',
      issue_date: '2026-12-04',
      counterparty_name: 'ABC',
      title: 'Kara umowna',
      reason: 'penalty',
      items: [{ description: 'Kara za 5 dni opóźnienia (§ 8 umowy)', amount: '1 250,50' }],
    })
    expect('note' in ok && ok.note.total).toBe(1250.5)
  })
  it('kwota słownie', () => {
    expect(amountInWords(1250.5)).toBe('одна тисяча двісті пʼятдесят гривень 50 копійок')
    expect(amountInWords(2)).toBe('дві гривні 00 копійок')
    expect(amountInWords(112.01)).toBe('сто дванадцять гривень 01 копійка')
    expect(amountInWords(22000.03)).toBe('двадцять дві тисячі гривень 03 копійки')
    expect(amountInWords(1)).toBe('одна гривня 00 копійок')
    expect(amountInWords(2_000_011)).toBe('два мільйони одинадцять гривень 00 копійок')
    expect(amountInWords(21, 'EUR')).toBe('двадцять один EUR 00/100')
  })
})
