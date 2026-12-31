import { describe, expect, it } from 'vitest'
import {
  employmentKindOf,
  fixedTermUsage,
  mergeParams,
  missingFor,
  nextContractParams,
  nextContractSuggestion,
  type KindRowLike,
} from '@/lib/hr/contracts/register'

const row = (
  id: string,
  kind: 'trial' | 'fixed' | 'indefinite',
  start: string,
  end: string | null,
  status = 'signed',
): KindRowLike => ({
  id,
  worker_id: 'w1',
  doc_type: 'contract',
  kind: 'employment_contract',
  status,
  start_date: start,
  end_date: end,
  terminated_at: null,
  params: {
    employment_kind: kind,
    start,
    end,
    indefinite: kind === 'indefinite',
    position: 'magazynier',
    salary: 5200,
    work_time: 'pełny etat',
  },
})

describe('rodzaje umowy o pracę', () => {
  it('rodzaj wybrany wprost zostaje, nawet bez daty końca (program dopyta o koniec)', () => {
    expect(employmentKindOf({ employment_kind: 'fixed' })).toBe('fixed')
    expect(employmentKindOf({ employment_kind: 'trial' })).toBe('trial')
    expect(employmentKindOf({})).toBe('indefinite')
    expect(employmentKindOf({ end: '2027-06-30' })).toBe('fixed')
    expect(employmentKindOf({ employment_kind: 'fixed', indefinite: true })).toBe('indefinite')
    expect(
      missingFor(
        'employment_contract',
        { start: '2027-01-01', employment_kind: 'fixed', position: 'x', salary: 1, work_time: '1/1', workplace: 'y' },
        { pesel: '1', address: 'a' },
      ),
    ).toEqual(['period'])
  })

  it('wybór „na czas nieokreślony” kasuje datę końca, inny rodzaj zdejmuje „nieokreślony”', () => {
    expect(mergeParams({ end: '2027-06-30' }, { employment_kind: 'indefinite' })).toMatchObject({
      indefinite: true,
      end: null,
    })
    expect(mergeParams({ indefinite: true }, { employment_kind: 'fixed' })).toMatchObject({
      indefinite: false,
      employment_kind: 'fixed',
    })
  })
})

describe('строкові договори (ст. 23, 39¹ КЗпП)', () => {
  const t = (start: string, end: string) => ({
    id: 'n',
    worker_id: 'w1',
    start_date: start,
    end_date: end,
    terminated_at: null,
    kind: 'fixed' as const,
  })
  it('перший строковий після випробування – без попередження, другий строковий поспіль – з попередженням', () => {
    expect(
      fixedTermUsage([row('a', 'trial', '2026-01-01', '2026-03-31')], t('2026-04-01', '2026-12-31')),
    ).toMatchObject({ count: 1, overCount: false })
    expect(
      fixedTermUsage([row('a', 'fixed', '2025-01-01', '2025-12-31')], t('2026-01-01', '2026-12-31')).overCount,
    ).toBe(true)
  })
})

describe('підказка наступного договору', () => {
  it('після випробування: строковий або безстроковий', () => {
    const trial = row('a', 'trial', '2026-10-01', '2026-12-31')
    expect(nextContractSuggestion(trial, [trial], '2026-12-11')).toMatchObject({
      reason: 'after_trial',
      options: ['fixed', 'indefinite'],
    })
  })
  it('після строкового рекомендується безстроковий', () => {
    const f = row('a', 'fixed', '2026-01-01', '2026-12-31')
    expect(nextContractSuggestion(f, [f], '2026-12-11')).toMatchObject({
      reason: 'limit_reached',
      options: ['indefinite', 'fixed'],
    })
  })
  it('наступний договір бере умови попереднього', () => {
    expect(nextContractParams({ position: 'комірник', salary: 15000 }, '2027-01-01', 'fixed')).toMatchObject({
      position: 'комірник',
      end: null,
      employment_kind: 'fixed',
    })
  })
})
