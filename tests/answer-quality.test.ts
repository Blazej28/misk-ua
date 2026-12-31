import { describe, expect, it } from 'vitest'
import {
  cleanReview,
  detectCategory,
  personalDataHits,
  periodKey,
  qualityFields,
  qualityStats,
  reviewBlocker,
  type QualityRow,
} from '@/lib/si-msk/answer-quality-core'

const row = (p: Partial<QualityRow>): QualityRow => ({
  created_at: '2026-12-01T10:00:00Z',
  company_id: 'c1',
  category: 'taxes',
  answer_source: 'model',
  verification_status: 'pending',
  error_reason: null,
  answer: 'odp',
  ...p,
})

describe('skuteczność MiSKI – kategorie i rejestr', () => {
  it('rozpoznaje kategorię ze ścieżki i słów', () => {
    expect(detectCategory({ question: 'do księgowej: coś', intent: 'polecenie: do księgowej' })).toBe('command')
    expect(detectCategory({ question: 'ZUS', taxIntent: true })).toBe('taxes')
    expect(detectCategory({ question: 'ile wydałem', tools: ['suma_zakupow'] })).toBe('costs')
    expect(detectCategory({ question: 'Виставити рахунок для Коваленка' })).toBe('invoices')
    expect(detectCategory({ question: 'Скільки мені сплатити податку?' })).toBe('taxes')
    expect(detectCategory({ question: 'Де кнопка експорту?' })).toBe('app')
    expect(detectCategory({ question: 'Добрий день' })).toBe('other')
  })
  it('przekazana sprawa ma status „forwarded”, reszta czeka na weryfikację', () => {
    expect(qualityFields({ question: 'x', source: 'model', forwarded: true }).verification_status).toBe('forwarded')
    expect(qualityFields({ question: 'x', source: 'code', forwarded: false })).toMatchObject({
      verification_status: 'pending',
      answer_source: 'code',
    })
  })
})

describe('ocena księgowej', () => {
  it('niepoprawna wymaga przyczyny i poprawki', () => {
    expect(cleanReview({ status: 'incorrect' })).toHaveProperty('error')
    expect(cleanReview({ status: 'incorrect', error_reason: 'wrong_law' })).toHaveProperty('error')
    expect(
      cleanReview({ status: 'incorrect', error_reason: 'wrong_law', corrected_answer: 'Dobra odpowiedź' }),
    ).toMatchObject({ status: 'incorrect', corrected_answer: 'Dobra odpowiedź' })
  })
  it('częściowo poprawna wymaga przyczyny, poprawka opcjonalna', () => {
    expect(cleanReview({ status: 'partial' })).toHaveProperty('error')
    expect(cleanReview({ status: 'partial', error_reason: 'incomplete' })).toMatchObject({ corrected_answer: null })
  })
  it('poprawna bez przyczyny; wysyłka klientowi tylko z poprawką', () => {
    expect(cleanReview({ status: 'correct', error_reason: 'other' })).toMatchObject({ error_reason: null })
    expect(cleanReview({ status: 'correct', send_to_client: true })).toHaveProperty('error')
    expect(cleanReview({ status: 'correct', propose_knowledge: true })).toMatchObject({ propose_knowledge: true })
    expect(cleanReview({ status: 'partial', error_reason: 'incomplete', propose_knowledge: true })).toHaveProperty(
      'error',
    )
  })
  it('nie ocenia przekazanych i błędów technicznych', () => {
    expect(reviewBlocker({ answer: null, verification_status: 'pending' })).toBeTruthy()
    expect(reviewBlocker({ answer: 'x', verification_status: 'forwarded' })).toBeTruthy()
    expect(reviewBlocker({ answer: 'x', verification_status: 'incorrect' })).toBeNull()
  })
})

describe('statystyki', () => {
  it('procent poprawnych tylko ze zweryfikowanych; niesprawdzone nie są poprawne', () => {
    const s = qualityStats(
      [
        row({ verification_status: 'correct' }),
        row({ verification_status: 'incorrect', error_reason: 'wrong_law' }),
        row({ verification_status: 'partial', error_reason: 'wrong_law' }),
        row({ verification_status: 'correct', answer_source: 'code' }),
        row({ verification_status: 'pending' }),
        row({ verification_status: 'forwarded', answer: 'przekazano' }),
        row({ verification_status: 'pending', answer: null }), // błąd techniczny
      ],
      'day',
    )
    expect(s.total).toBe(6)
    expect(s.failed).toBe(1)
    expect(s.verified).toBe(4)
    expect(s.pctCorrect).toBe(50)
    expect(s.pctNeedsCorrection).toBe(50)
    expect(s.pctForwarded).toBe(16.7)
    expect(s.topErrors[0]).toEqual({ reason: 'wrong_law', count: 2 })
    expect(s.bySource.find(b => b.source === 'code')?.pctCorrect).toBe(100)
  })
  it('brak sprawdzonych = brak procentu (nie 0 i nie 100)', () => {
    const s = qualityStats([row({})], 'week')
    expect(s.pctCorrect).toBeNull()
    expect(s.pctNeedsCorrection).toBeNull()
  })
  it('okresy: dzień, tydzień od poniedziałku, miesiąc', () => {
    expect(periodKey('2026-12-10T12:00:00Z', 'day')).toBe('2026-12-10')
    expect(periodKey('2026-12-10T12:00:00Z', 'week')).toBe('2026-12-07')
    expect(periodKey('2026-12-10T12:00:00Z', 'month')).toBe('2026-12')
  })
})

describe('anonimizacja przed publikacją wiedzy', () => {
  it('wykrywa dane firmy i osób', () => {
    expect(personalDataHits('Napisz na jan@firma.pl')).toContain('email')
    expect(personalDataHits('NIP 525-123-45-67')).toContain('id_number')
    expect(personalDataHits('Faktura FV/12/2026 jest opłacona')).toContain('doc_number')
    expect(personalDataHits('Zadzwoń 600 100 200')).toContain('phone')
    expect(personalDataHits('Konto PL61 1090 1014 0000 0712 1981 2874')).toContain('iban')
    expect(personalDataHits('Фірма Коваленко має борг', ['ТОВ Коваленко'])).toContain('name')
    expect(personalDataHits('Picobello ma zaległość', ['Picobello'])).toContain('name')
    expect(personalDataHits('Limit zwolnienia z VAT wynosi 200 000 zł rocznie.')).toEqual([])
  })
})
