import { describe, expect, it } from 'vitest'
import { decisionStats, rateText, wilsonInterval, type StatDecision } from '@/lib/decisions/stats-core'
import { calibrateConfidence, type CalibrationInput } from '@/lib/decisions/calibration'

const d = (p: Partial<StatDecision>): StatDecision => ({
  id: p.id ?? 'x',
  case_id: p.case_id ?? p.id ?? 'x',
  proposal_key: 'k',
  company_id: 'A',
  area: 'vat',
  decision: 'zatwierdz',
  decided_at: '2027-01-01',
  ...p,
})

describe('skuteczność podpowiedzi', () => {
  const rows = [
    d({ id: 'a1', case_id: 'c1', decision: 'zatwierdz', ai_confidence_label: 'wysoki' }),
    // korekta: przypadek c2 liczony raz, wg obowiązującej decyzji
    d({ id: 'b1', case_id: 'c2', decision: 'zatwierdz', decided_at: '2027-01-01' }),
    d({ id: 'b2', case_id: 'c2', decision: 'popraw', supersedes_id: 'b1', decided_at: '2027-01-02' }),
    d({ id: 'c1', case_id: 'c3', decision: 'odrzuc', area: 'cit' }),
    d({ id: 'd1', case_id: 'c4', decision: 'konsultacja' }),
  ]
  const outs = [
    { decision_id: 'a1', kind: 'blad_po_zatwierdzeniu', source: 'ksiegowa' },
    { decision_id: 'a1', kind: 'zakwestionowana', source: 'kontrola_urzedu' },
    { decision_id: 'b2', kind: 'potwierdzona', source: 'specjalista' },
  ]
  const s = decisionStats(rows, outs)

  it('liczniki: propozycje, bez zmian, po poprawkach, odrzucone, konsultacje, błędy po zatwierdzeniu', () => {
    expect(s.total).toMatchObject({
      proposals: 4,
      approved: 1,
      corrected: 1,
      rejected: 1,
      consultation: 1,
      errorsAfterApproval: 1,
    })
  })

  it('zgodność z księgowymi osobno od skuteczności potwierdzonej niezależnie', () => {
    expect(s.total.accountantAgreement).toBe(0.333)
    expect(s.total.independentChecked).toBe(2)
    expect(s.total.independentAccuracy).toBe(0.5)
  })

  it('podział wg obszaru i deklarowanej pewności', () => {
    expect(s.by.area.map(b => [b.key, b.proposals])).toEqual([
      ['vat', 3],
      ['cit', 1],
    ])
    expect(s.by.ai_confidence_label.find(b => b.key === 'wysoki')?.errorsAfterApproval).toBe(1)
  })
})

describe('kalibracja pewności – nie z deklaracji modelu', () => {
  const strong: CalibrationInput = {
    ruleStatus: 'VERIFIED',
    checkedAt: '2027-01-01',
    today: '2027-02-01',
    dataCompleteness: 1,
    ruleClarity: 1,
    history: {
      decided: 200,
      approved: 196,
      corrected: 3,
      rejected: 1,
      errorsAfterApproval: 0,
      independentChecked: 20,
      independentConfirmed: 20,
    },
  }

  it('dobre źródło, pełne dane i potwierdzona historia → wysoki', () => {
    expect(calibrateConfidence(strong).label).toBe('wysoki')
  })

  it('model deklaruje 100%, ale brak historii → najwyżej średni', () => {
    const c = calibrateConfidence({
      ...strong,
      modelSelfReport: 1,
      history: {
        decided: 0,
        approved: 0,
        corrected: 0,
        rejected: 0,
        errorsAfterApproval: 0,
        independentChecked: 0,
        independentConfirmed: 0,
      },
    })
    expect(c.label).not.toBe('wysoki')
    expect(c.caps.join()).toMatch(/mniej niż 5/)
  })

  it('niepełne dane, robocza interpretacja albo dużo błędów po zatwierdzeniu obniżają poziom', () => {
    expect(calibrateConfidence({ ...strong, dataCompleteness: 0.5 }).label).toBe('niski')
    expect(calibrateConfidence({ ...strong, ruleStatus: 'INTERPRETATION_PENDING' }).label).toBe('średni')
    expect(calibrateConfidence({ ...strong, history: { ...strong.history, errorsAfterApproval: 40 } }).label).toBe(
      'niski',
    )
  })

  it('wyjątek, zmiana przepisów i wysoka kwota → najwyżej średni', () => {
    expect(calibrateConfidence({ ...strong, possibleExceptions: 1 }).label).toBe('średni')
    expect(calibrateConfidence({ ...strong, law: { effectiveFrom: '2027-01-01' } }).label).toBe('średni')
    expect(calibrateConfidence({ ...strong, law: { nextChange: '2027-03-01' } }).label).toBe('średni')
    expect(calibrateConfidence({ ...strong, law: { effectiveFrom: '2024-01-01' } }).label).toBe('wysoki')
    expect(calibrateConfidence({ ...strong, amountAtRisk: 5000 }).label).toBe('średni')
    expect(calibrateConfidence({ ...strong, amountAtRisk: 200 }).label).toBe('wysoki')
  })

  it('procent dopiero od 30 przypadków i zawsze z przedziałem', () => {
    const few = calibrateConfidence({
      ...strong,
      history: { ...strong.history, decided: 12, approved: 12, corrected: 0, rejected: 0 },
    })
    expect(few.percentAllowed).toBe(false)
    expect(few.display).not.toMatch(/%/)
    expect(few.display).toContain('12 podobnych przypadków')
    const many = calibrateConfidence(strong)
    expect(many.percentAllowed).toBe(true)
    expect(many.display).toMatch(/przedział 95%/)
    expect(rateText(5, 10)).toBe('5 z 10 (za mało przypadków na procent)')
    const [lo, hi] = wilsonInterval(196, 200)!
    expect(lo).toBeGreaterThan(0.94)
    expect(hi).toBeLessThan(1)
  })
})
