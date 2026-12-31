import { describe, expect, it } from 'vitest'
import {
  conflictAllows,
  conflictState,
  detectConflicts,
  type ConflictDecisionRow,
} from '@/lib/decisions/conflicts-core'
import { CURRENT_AUTONOMY_STAGE, readiness } from '@/lib/decisions/autonomy-core'
import type { Bucket } from '@/lib/decisions/stats-core'

const d = (id: string, company: string, decision: string, ctx: Record<string, unknown> = {}): ConflictDecisionRow => ({
  id,
  company_id: company,
  area: 'vat',
  rule_code: 'VAT-ODLICZENIE',
  case_type: 'paliwo',
  decision,
  legal_basis: decision === 'odrzuc' ? 'art. 86a' : 'art. 86',
  business_context: ctx,
  decided_at: `2027-01-0${id.length}T10:00:00Z`,
})

describe('konflikty decyzji – bez wyboru większości', () => {
  it('różne decyzje różnych firm = konflikt; strony w stałej kolejności, nie wg liczby', () => {
    const rows = [
      d('a', 'f1', 'odrzuc', { pojazd: 'osobowy' }),
      d('bb', 'f2', 'odrzuc', { pojazd: 'osobowy' }),
      d('ccc', 'f3', 'odrzuc', { pojazd: 'osobowy' }),
      d('dddd', 'f4', 'zatwierdz', { pojazd: 'ciezarowy' }),
    ]
    const [c] = detectConflicts(rows)
    expect(c.key).toBe('vat|VAT-ODLICZENIE|paliwo')
    expect(c.sides.map(s => s.decision)).toEqual(['zatwierdz', 'odrzuc'])
    expect(c.sides[1].companies).toBe(3)
    expect(c.context_differences).toEqual(['pojazd'])
    expect(c.sides[0].legal_bases).toEqual(['art. 86'])
  })

  it('jedna firma zmieniająca zdanie albo brak reguły i przypadku to nie konflikt', () => {
    expect(detectConflicts([d('a', 'f1', 'odrzuc'), d('bb', 'f1', 'zatwierdz')])).toEqual([])
    expect(
      detectConflicts([
        { ...d('a', 'f1', 'odrzuc'), rule_code: null, case_type: null },
        { ...d('bb', 'f2', 'zatwierdz'), rule_code: null, case_type: null },
      ]),
    ).toEqual([])
    expect(detectConflicts([d('a', 'f1', 'zatwierdz'), d('bb', 'f2', 'zatwierdz')])).toEqual([])
  })

  it('otwarty konflikt blokuje regułę; rozstrzygnięcie przepuszcza tylko wskazaną stronę', () => {
    const key = 'vat|VAT-ODLICZENIE|paliwo'
    const opened = [
      {
        conflict_key: key,
        action: 'wykryty',
        resolution: null,
        chosen_decision: null,
        condition: null,
        created_at: '1',
      },
    ]
    expect(conflictAllows(conflictState(opened, key), 'zatwierdz').ok).toBe(false)
    expect(conflictAllows(null, 'zatwierdz').ok).toBe(true)
    const one = [
      ...opened,
      {
        conflict_key: key,
        action: 'rozstrzygniety',
        resolution: 'jedna_poprawna',
        chosen_decision: 'odrzuc',
        condition: null,
        created_at: '2',
      },
    ]
    expect(conflictAllows(conflictState(one, key), 'odrzuc').ok).toBe(true)
    expect(conflictAllows(conflictState(one, key), 'zatwierdz').ok).toBe(false)
    const reopened = [
      ...one,
      {
        conflict_key: key,
        action: 'ponownie_otwarty',
        resolution: null,
        chosen_decision: null,
        condition: null,
        created_at: '3',
      },
    ]
    expect(conflictState(reopened, key).open).toBe(true)
    const ctx = [
      ...opened,
      {
        conflict_key: key,
        action: 'rozstrzygniety',
        resolution: 'rozne_konteksty',
        chosen_decision: null,
        condition: 'samochód ciężarowy',
        created_at: '2',
      },
    ]
    expect(conflictAllows(conflictState(ctx, key), 'zatwierdz')).toEqual({ ok: true, condition: 'samochód ciężarowy' })
  })
})

describe('etapy autonomii – bez automatycznego przejścia', () => {
  const b = (o: Partial<Bucket>): Bucket => ({
    key: 'vat',
    proposals: 0,
    approved: 0,
    corrected: 0,
    rejected: 0,
    consultation: 0,
    errorsAfterApproval: 0,
    accountantAgreement: null,
    independentChecked: 0,
    independentConfirmed: 0,
    independentAccuracy: null,
    ...o,
  })
  it('obecny etap to 2; kryteria tylko informują', () => {
    expect(CURRENT_AUTONOMY_STAGE).toBe(2)
    const good = b({ approved: 199, corrected: 1, independentChecked: 60, independentConfirmed: 60 })
    expect(readiness(good, b({}), 0).ready).toBe(true)
    expect(readiness(good, b({ errorsAfterApproval: 1 }), 0).ready).toBe(false)
    expect(readiness(good, b({}), 1).ready).toBe(false)
    expect(readiness(b({ approved: 50 }), null, 0).criteria.find(c => c.key === 'cases')?.met).toBe(false)
  })
})
