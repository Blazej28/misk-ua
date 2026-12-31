import { describe, expect, it } from 'vitest'
import { groupGaps, isGap } from '@/lib/si-msk/knowledge-gaps-core'

const it_ = (id: string, question: string, extra: Record<string, unknown> = {}) => ({
  id,
  question,
  company_id: 'c1',
  created_at: `2026-12-${String(10 + Number(id.slice(1))).padStart(2, '0')}T10:00:00Z`,
  ...extra,
})

describe('Kolejka „MiSKa nie wiedziała”', () => {
  it('do kolejki wchodzą tylko nierozpatrzone: nie wiedziała, brak danych, łapka w dół', () => {
    expect(isGap({ flag_reason: 'unknown' })).toBe(true)
    expect(isGap({ flag_reason: 'no_data' })).toBe(true)
    expect(isGap({ rating: -1 })).toBe(true)
    expect(isGap({ flag_reason: 'error' })).toBe(false)
    expect(isGap({ rating: 1 })).toBe(false)
    expect(isGap({ flag_reason: 'unknown', reviewed_at: '2026-12-01' })).toBe(false)
    expect(isGap({ flag_reason: 'unknown', admin_replied_at: '2026-12-01' })).toBe(false)
  })

  it('łączy podobne pytania (odmiana słów, krótsze w dłuższym), rozdziela różne', () => {
    const g = groupGaps([
      it_('a1', 'Jak wystawić fakturę korygującą?'),
      it_('a2', 'jak wystawic fakture korygujaca do faktury z KSeF', { company_id: 'c2' }),
      it_('a3', 'Gdzie zmienić hasło do konta?'),
    ])
    expect(g).toHaveLength(2)
    const kor = g.find(x => x.count === 2)!
    expect(kor.companies).toBe(2)
    expect(kor.question).toMatch(/KSeF/) // najnowsze pytanie jako tytuł
  })

  it('najpierw grupy, w których ktoś czeka, potem najczęstsze', () => {
    const g = groupGaps([
      it_('a1', 'limit kasy fiskalnej'),
      it_('a2', 'limit kasy fiskalnej 2027'),
      it_('a3', 'urlop na żądanie ile dni', { escalated_at: '2026-12-13' }),
    ])
    expect(g[0].question).toMatch(/urlop/)
    expect(g[0].waitingIds).toEqual(['a3'])
    expect(g[1].count).toBe(2)
    expect(g[1].waitingIds).toEqual([])
  })

  it('podpowiada wpis wiedzy, który już wygląda na odpowiedź (min. 2 wspólne słowa)', () => {
    const know = [
      { question: 'Jak wystawić fakturę korygującą', answer: 'Faktury → Sprzedaż → Koryguj', company_id: null },
      { question: 'Faktura', answer: 'x', company_id: null },
    ]
    const [g] = groupGaps([it_('a1', 'jak wystawić korygującą fakturę')], know)
    expect(g.known?.answer).toMatch(/Koryguj/)
    const [h] = groupGaps([it_('a1', 'faktura proforma waluta')], know)
    expect(h.known).toBeNull()
  })
})
