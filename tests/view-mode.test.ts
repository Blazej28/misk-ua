import { describe, expect, it } from 'vitest'
import { canUseAccountantMode } from '@/lib/view-mode'

describe('tryb księgowej', () => {
  it('konto księgowe i superadmin', () => {
    expect(canUseAccountantMode('accountant')).toBe(true)
    expect(canUseAccountantMode('super_admin')).toBe(true)
  })
  it('konto „client” z rolą księgowej w firmie też ma tryb księgowej', () => {
    expect(canUseAccountantMode('client', true)).toBe(true)
    expect(canUseAccountantMode('client', false)).toBe(false)
    expect(canUseAccountantMode('client')).toBe(false)
  })
})
