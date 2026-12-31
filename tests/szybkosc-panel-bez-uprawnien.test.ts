import { afterEach, describe, expect, it, vi } from 'vitest'
import { accessFor, type MyCompanyAccess } from '@/lib/use-company-access'
import { safeErrorText } from '@/lib/security/safe-error'

vi.mock('@/lib/session', () => ({ getSession: async () => null, getSessionUser: async () => null }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))
afterEach(() => vi.restoreAllMocks())

describe('panel po zmianie firmy', () => {
  const owner = { role: 'company_owner', view: { bank: true } } as unknown as MyCompanyAccess

  it('dostęp do poprzedniej firmy nie dotyczy nowej (karty nie pytają o zakazane moduły)', () => {
    expect(accessFor({ id: 'A', access: owner }, 'A')).toBe(owner)
    expect(accessFor({ id: 'A', access: owner }, 'B')).toBeNull()
    expect(accessFor(null, 'A')).toBeNull()
    expect(accessFor({ id: 'A', access: owner }, null)).toBeNull()
  })
})

describe('log odmów dostępu', () => {
  it('403 nie trafia do logu błędów, a inne błędy i komunikaty bazy tak', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const { jsonError } = await import('@/lib/auth/company-access')
    const res = jsonError(403, 'Nie masz dostępu do tej części aplikacji')
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ success: false, error: 'Nie masz dostępu do tej części aplikacji' })
    expect(error).not.toHaveBeenCalled()
    expect(info).toHaveBeenCalledTimes(1)
    jsonError(500, 'Coś się zepsuło')
    expect(error).toHaveBeenCalledTimes(1)
    safeErrorText('permission denied for table users', { denied: true })
    expect(error).toHaveBeenCalledTimes(2)
  })
})
