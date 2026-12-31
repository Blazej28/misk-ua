import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/lib/auth/company-access', () => ({ jsonError: vi.fn(), requireUser: vi.fn() }))

import { servicePanelRequires2fa } from '@/lib/service-panel/access'

describe('panel obsługi programu – przełącznik wymogu 2FA', () => {
  afterEach(() => {
    delete process.env.MISK_SUPERADMIN_2FA
  })
  it('MISK_SERVICE_PANEL_2FA=off wyłącza wymóg', () => {
    expect(servicePanelRequires2fa('off')).toBe(false)
    expect(servicePanelRequires2fa(' OFF ')).toBe(false)
  })
  it('domyślnie wymaga 2FA (decyzja właściciela z 30.12.2026)', () => {
    expect(servicePanelRequires2fa(undefined)).toBe(true)
    expect(servicePanelRequires2fa('')).toBe(true)
    expect(servicePanelRequires2fa('on')).toBe(true)
    expect(servicePanelRequires2fa(' ON ')).toBe(true)
  })
  it('awaryjne MISK_SUPERADMIN_2FA=off wyłącza też ten wymóg', () => {
    process.env.MISK_SUPERADMIN_2FA = 'off'
    expect(servicePanelRequires2fa('on')).toBe(false)
  })
})
