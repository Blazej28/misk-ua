import { describe, it, expect } from 'vitest'
import {
  builtinTemplate,
  contractValues,
  fillTemplate,
  parseContract,
  statementEffect,
  statementText,
  withStatement,
  type ZusStatement,
} from '@/lib/hr/contracts/templates'

const base: ZusStatement = { mode: 'new' }
const data = {
  kind: 'civil_law' as const,
  number: 'UZ 3/2026',
  contract_date: '2026-12-02',
  place: 'Kraków',
  company: { name: 'Firma', address: 'ul. A 1, 30-001 Kraków', nip: '1234567890', representative: 'Jan' },
  worker: { first_name: 'Anna', last_name: 'Nowak', address: 'ul. B 2', pesel: '02270803628' },
  start: '2026-12-02',
  end: null,
  payment: 'cash' as const,
}

describe('oświadczenie zleceniobiorcy', () => {
  it('bez odpowiedzi drukuje TAK / NIE do skreślenia z przypisem', () => {
    const t = statementText(base)
    expect(t).toContain('umowy o pracę u innego pracodawcy: TAK / NIE*')
    expect(t).toContain('Jeśli tak – pracodawca:')
    expect(t).toContain('* niepotrzebne skreślić')
    expect(t).toContain('[PODPIS:')
  })
  it('odpowiedzi z kartoteki są pogrubione, bez przypisu gdy wszystko zaznaczone', () => {
    const t = statementText({
      mode: 'new',
      other_employment: 'yes',
      other_employer: 'ABC {{x}}',
      other_employment_min: 'yes',
      other_civil: 'no',
      business: 'no',
      student: 'no',
      pension: 'none',
      disability: 'none',
      unemployed: 'no',
      parental: 'no',
      sickness: 'yes',
    })
    expect(t).toContain('innego pracodawcy: **TAK**. Pracodawca: ABC x;')
    expect(t).toContain('dobrowolnym ubezpieczeniem chorobowym z tytułu tej umowy: **TAK**')
    expect(t).not.toContain('niepotrzebne skreślić')
    expect(t).not.toContain('Jeśli tak')
  })
  it('wariant „bez zmian” z datą poprzedniego oświadczenia', () => {
    const t = statementText({ mode: 'unchanged', previous_date: '2026-01-05' })
    expect(t).toContain('w dniu 05.01.2026')
    expect(t).toContain('pozostają bez zmian i są nadal w mocy')
  })
  it('dokleja się od nowej strony tylko do umowy zlecenia', () => {
    const body = builtinTemplate('civil_law').body
    expect(withStatement(body, 'civil_law', { mode: 'none' })).toBe(body)
    expect(withStatement(body, 'employment_contract', base)).toBe(body)
    const filled = fillTemplate(withStatement(body, 'civil_law', base), contractValues(data), true)
    expect(filled).toContain('Ja, niżej podpisana **Anna Nowak**')
    expect(filled).toContain('Jestem zatrudniona')
    expect(filled).not.toMatch(/\{\{/)
    expect(parseContract(filled).filter(b => b.kind === 'page')).toHaveLength(2)
  })
  it('podpowiedź skutku dla składek', () => {
    expect(statementEffect({ mode: 'new', student: 'yes' })).toMatch(/bez składek/)
    expect(statementEffect({ mode: 'unchanged' })).toBeNull()
  })
})
