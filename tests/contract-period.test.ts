import { describe, expect, it } from 'vitest'
import { checkContractPeriod } from '@/lib/hr/contract-period'

const today = '2026-12-02'

describe('okres umowy', () => {
  it('koniec przed początkiem pracy blokuje zapis', () => {
    const r = checkContractPeriod(
      { contract_date: '2026-11-01', contract_start: '2026-11-02', contract_end: '2026-11-01' },
      today,
    )
    expect(r.error).toContain('nie może być wcześniej')
  })
  it('koniec przed datą zawarcia (bez początku) blokuje zapis', () => {
    expect(checkContractPeriod({ contract_date: '2026-11-10', contract_end: '2026-11-01' }, today).error).not.toBeNull()
  })
  it('umowa po terminie daje ostrzeżenie', () => {
    const r = checkContractPeriod({ contract_date: '2026-10-01', contract_end: '2026-11-30' }, today)
    expect(r.error).toBeNull()
    expect(r.warnings.join(' ')).toContain('po terminie')
  })
  it('bezterminowa i przyszła bez ostrzeżeń', () => {
    expect(checkContractPeriod({ contract_date: '2026-11-01' }, today)).toEqual({ error: null, warnings: [] })
    expect(checkContractPeriod({ contract_date: '2026-11-01', contract_end: '2027-10-31' }, today)).toEqual({
      error: null,
      warnings: [],
    })
  })
  it('początek przed zawarciem – ostrzeżenie', () => {
    const r = checkContractPeriod({ contract_date: '2026-11-05', contract_start: '2026-11-01' }, today)
    expect(r.warnings[0]).toContain('przed datą zawarcia')
  })
})
