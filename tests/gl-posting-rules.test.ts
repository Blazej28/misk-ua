import { describe, expect, it } from 'vitest'
import {
  applyRules,
  baseConfidence,
  learnFromEdit,
  normName,
  parseAiSuggestion,
  type Proposal,
} from '@/lib/gl/posting-rules'

const purchase = (account = '402', description = 'Zakup'): Proposal => ({
  journal: 'ZAK',
  doc_number: 'FV/1',
  doc_date: '2026-03-01',
  booking_date: '2026-03-01',
  description,
  counterparty_nip: '5260250274',
  counterparty_name: 'Orlen S.A.',
  source_key: 'ksefz:abc',
  lines: [
    { account_number: account, side: 'Wn', amount: 100 },
    { account_number: '221', side: 'Wn', amount: 23 },
    { account_number: '202', side: 'Ma', amount: 123, settlement_doc: 'FV/1' },
  ],
})
const bank = (): Proposal => ({
  journal: 'BANK',
  doc_number: 'WB 2026-03-02',
  doc_date: '2026-03-02',
  booking_date: '2026-03-02',
  description: 'Opłata za prowadzenie rachunku',
  counterparty_name: 'mBank S.A.',
  source_key: 'bank:t1',
  lines: [
    { account_number: '249', side: 'Wn', amount: 15, description: 'Do wyjaśnienia: przypisz konto' },
    { account_number: '130', side: 'Ma', amount: 15 },
  ],
})

describe('propozycje dekretów', () => {
  it('pewność ze schematu: zakup bez kategorii niski, wyciąg do wyjaśnienia bardzo niski', () => {
    expect(baseConfidence(purchase()).confidence).toBe(60)
    expect(baseConfidence(purchase('409', 'Zakup (koszt NKUP)')).confidence).toBe(85)
    expect(baseConfidence(bank()).confidence).toBe(40)
    expect(baseConfidence({ ...bank(), source_key: 'sale:1' }).confidence).toBe(98)
  })

  it('nauka: zmienione konto kosztu dostawcy i konto zamiast 249 w wyciągu', () => {
    const r = learnFromEdit(purchase(), { lines: purchase('401').lines })
    expect(r).toEqual({ kind: 'purchase', match_key: '5260250274', match_label: 'Orlen S.A.', account_number: '401' })
    expect(learnFromEdit(purchase(), { lines: purchase().lines })).toBeNull()
    const b = learnFromEdit(bank(), {
      lines: [
        { account_number: '409', side: 'Wn', amount: 15 },
        { account_number: '130', side: 'Ma', amount: 15 },
      ],
    })
    expect(b).toMatchObject({ kind: 'bank', match_key: 'mbank', account_number: '409' })
  })

  it('reguły podmieniają konto i podnoszą pewność', () => {
    const [p, b] = applyRules(
      [purchase(), bank()],
      [
        { kind: 'purchase', match_key: '5260250274', account_number: '401', hits: 3 },
        { kind: 'bank', match_key: normName('MBANK SA'), account_number: '409', hits: 1 },
      ],
    )
    expect(p.lines[0].account_number).toBe('401')
    expect(p.ai_confidence).toBe(94)
    expect(p.ai_reason).toContain('Orlen')
    expect(b.lines[0]).toMatchObject({ account_number: '409', description: null })
    expect(b.ai_confidence).toBe(88)
  })

  it('odpowiedź AI musi wskazać konto z planu kont, pewność najwyżej 90', () => {
    const known = new Set(['401', '402'])
    expect(parseAiSuggestion('{"account":"401","confidence":99,"reason":"paliwo"}', known)).toEqual({
      account: '401',
      confidence: 90,
      reason: 'paliwo',
    })
    expect(parseAiSuggestion('{"account":"999","confidence":50}', known)).toBeNull()
    expect(parseAiSuggestion('brak', known)).toBeNull()
  })
})
