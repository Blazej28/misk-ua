import { describe, it, expect } from 'vitest'
import { computeSetupSteps } from '@/lib/client/setup-steps'

const none = { ksefConnected: false, ksefStarted: false, companyComplete: false, bankAccount: false, emailInbox: false }

describe('computeSetupSteps', () => {
  it('liczy postęp i kolejność kroków, bez KSeF w wersji UA', () => {
    const s = computeSetupSteps({ ...none, companyComplete: true }, 'c1')
    expect(s.steps.map(x => x.id)).toEqual(['company', 'bank', 'email'])
    expect(s.done).toBe(1)
    expect(s.percent).toBe(33)
    expect(s.steps[0].href).toBe('/companies/c1')
  })
  it('komplet = 100% bez KSeF', () => {
    expect(
      computeSetupSteps({ ...none, companyComplete: true, bankAccount: true, emailInbox: true }, 'c').percent,
    ).toBe(100)
  })
})

describe('adres e-mail firmy w podpowiedzi', () => {
  it('pokazuje rzeczywisty adres firmy, gdy jest nadany', () => {
    const base = {
      ksefConnected: false,
      ksefStarted: false,
      companyComplete: false,
      bankAccount: false,
      emailInbox: true,
    }
    const withAddr = computeSetupSteps({ ...base, emailAddress: 'fachowcy@dokumenty.mojasuperksiegowa.pl' }, 'c1')
    expect(withAddr.steps.find(s => s.id === 'email')?.hint).toContain('fachowcy@dokumenty.mojasuperksiegowa.pl')
    expect(computeSetupSteps(base, 'c1').steps.find(s => s.id === 'email')?.hint).not.toContain('nazwa@')
  })
})
