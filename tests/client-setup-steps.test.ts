import { describe, it, expect } from 'vitest'
import { computeSetupSteps } from '@/lib/client/setup-steps'

const none = { ksefConnected: false, ksefStarted: false, companyComplete: false, bankAccount: false, emailInbox: false }

describe('computeSetupSteps', () => {
  it('liczy postęp i kolejność kroków', () => {
    const s = computeSetupSteps({ ...none, companyComplete: true }, 'c1')
    expect(s.steps.map(x => x.id)).toEqual(['ksef', 'company', 'bank', 'email'])
    expect(s.done).toBe(1)
    expect(s.percent).toBe(25)
    expect(s.steps[1].href).toBe('/companies/c1')
  })
  it('rozpoczęte połączenie KSeF to „Dokończ połączenie”', () => {
    expect(computeSetupSteps(none, 'c').steps[0].action).toBe('Połącz z KSeF')
    expect(computeSetupSteps({ ...none, ksefStarted: true }, 'c').steps[0].action).toBe('Dokończ połączenie')
  })
  it('komplet = 100%', () => {
    const s = computeSetupSteps({ ksefConnected: true, ksefStarted: true, companyComplete: true, bankAccount: true, emailInbox: true }, 'c')
    expect(s.percent).toBe(100)
    expect(s.ksefConnected).toBe(true)
  })
})

describe('adres e-mail firmy w podpowiedzi', () => {
  it('pokazuje rzeczywisty adres firmy, gdy jest nadany', () => {
    const base = { ksefConnected: false, ksefStarted: false, companyComplete: false, bankAccount: false, emailInbox: true }
    const withAddr = computeSetupSteps({ ...base, emailAddress: 'fachowcy@dokumenty.mojasuperksiegowa.pl' }, 'c1')
    expect(withAddr.steps.find(s => s.id === 'email')?.hint).toContain('fachowcy@dokumenty.mojasuperksiegowa.pl')
    expect(computeSetupSteps(base, 'c1').steps.find(s => s.id === 'email')?.hint).not.toContain('nazwa@')
  })
})
