import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CompanyAccess } from '@/lib/auth/company-access'

// Kto widzi klucze projektu: właściciel i administrator tej firmy; superadmin tylko we własnej, w podglądzie nikt.
const own = vi.hoisted(() => ({ ids: [] as string[] }))
vi.mock('@/lib/auth/company-access', () => ({
  requireCompanyAccess: vi.fn(),
  ownerAdminCompanyIds: async () => own.ids,
}))
import { canManageSecrets } from '@/lib/it-projects/server'

const access = (o: Partial<CompanyAccess>) =>
  ({ user: { id: 'u' }, role: 'viewer', isSuperAdmin: false, ...o }) as unknown as CompanyAccess

describe('klucze projektu informatycznego', () => {
  beforeEach(() => {
    own.ids = []
  })
  it.each([
    ['company_owner', true],
    ['company_admin', true],
    ['accountant', false],
    ['invoicer', false],
    ['employee', false],
  ])('%s → %s', async (role, ok) => {
    expect(await canManageSecrets('a', access({ role } as Partial<CompanyAccess>))).toBe(ok)
  })
  it('superadmin tylko w firmie, w której sam jest właścicielem', async () => {
    const sa = access({ isSuperAdmin: true })
    expect(await canManageSecrets('a', sa)).toBe(false)
    own.ids = ['b']
    expect(await canManageSecrets('a', sa)).toBe(false)
    own.ids = ['a']
    expect(await canManageSecrets('a', sa)).toBe(true)
  })
  it('„Widok jako użytkownik” nigdy', async () => {
    const a = access({ role: 'company_owner', previewBy: 'admin' } as unknown as Partial<CompanyAccess>)
    expect(await canManageSecrets('a', a)).toBe(false)
  })
})
