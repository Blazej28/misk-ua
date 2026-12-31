import { describe, expect, it } from 'vitest'
import { buildDecisionRow, caseIdFor, DECISION_AREAS, markSuperseded, type DecisionInput } from '@/lib/decisions/core'

const base: DecisionInput = {
  companyId: 'co-1',
  area: 'vat',
  year: 2027,
  proposalKey: 'stawka:fv-1',
  fingerprint: 'fv-1:100.00',
  ai: {
    proposal: 'stawka 8%',
    argument: 'usługa budowlana w budownictwie objętym programem mieszkaniowym',
    legalBasis: 'art. 41 ust. 12 ustawy o VAT',
    lawVersion: 'stan prawny na 2027-01-01',
    confidenceLabel: 'średni',
    confidence: 0.6234,
    modelVersion: 'claude-test',
    ruleCode: 'VAT-8-BUD',
    ruleVersion: 2,
  },
  decision: 'zatwierdz',
  decidedBy: 'u-1',
}

describe('rejestr decyzji księgowych – budowa wpisu', () => {
  it('obejmuje wszystkie 15 obszarów z polecenia', () => {
    expect(Object.keys(DECISION_AREAS)).toHaveLength(15)
  })

  it('pełny wpis: przypadek, propozycja AI, przepisy, pewność, model i reguła', () => {
    const r = buildDecisionRow(base)
    if ('error' in r) throw new Error(r.error)
    expect(r.row).toMatchObject({
      case_id: caseIdFor('vat', 2027, 'stawka:fv-1'),
      ai_proposal: 'stawka 8%',
      legal_basis: 'art. 41 ust. 12 ustawy o VAT',
      law_version: 'stan prawny na 2027-01-01',
      ai_confidence_label: 'średni',
      ai_confidence: 0.623,
      model_version: 'claude-test',
      rule_code: 'VAT-8-BUD',
      rule_version: '2',
      scope: 'dokument',
      supersedes_id: null,
    })
  })

  it('odrzuca nieznany obszar, decyzję i zakres reguły ogólnej', () => {
    expect(buildDecisionRow({ ...base, area: 'akcyza' })).toEqual({ error: 'Nieznany obszar księgowości' })
    expect(buildDecisionRow({ ...base, decision: 'akceptuj' })).toEqual({ error: 'Nieznana decyzja' })
    // jedna decyzja nie może stać się regułą dla wszystkich klientów
    expect(buildDecisionRow({ ...base, scope: 'globalna' })).toEqual({ error: 'Nieznany zakres decyzji' })
  })

  it('uzasadnienie: wymagane poza „Zatwierdź” i przy zakresie firmy', () => {
    expect('error' in buildDecisionRow({ ...base, decision: 'odrzuc' })).toBe(true)
    expect('error' in buildDecisionRow({ ...base, scope: 'firma' })).toBe(true)
    expect('row' in buildDecisionRow({ ...base, scope: 'firma', justification: 'zawsze tak u tego klienta' })).toBe(
      true,
    )
  })

  it('pewność poza 0–1 odrzucona', () => {
    expect(buildDecisionRow({ ...base, ai: { ...base.ai, confidence: 1.4 } })).toEqual({
      error: 'Błędny poziom pewności',
    })
  })
})

describe('historia: korekty nie nadpisują poprzednich decyzji', () => {
  it('zastąpiona decyzja zostaje, ale oznaczona', () => {
    const rows = [
      { id: 'b', proposal_key: 'k', supersedes_id: 'a', decided_at: '2027-01-02' },
      { id: 'a', proposal_key: 'k', supersedes_id: null, decided_at: '2027-01-01' },
      { id: 'c', proposal_key: 'x', supersedes_id: null, decided_at: '2027-01-01' },
    ]
    const m = markSuperseded(rows)
    expect(m.map(r => [r.id, r.superseded])).toEqual([
      ['b', false],
      ['a', true],
      ['c', false],
    ])
  })
})
