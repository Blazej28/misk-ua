import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { FakeDb } from './helpers/fake-supabase'

// tryb „SA” na WhatsAppie (dane wszystkich firm) tylko dla superadmina z włączoną 2FA –
// tak jak w WWW, gdzie konto super_admin bez 2FA działa jak zwykłe konto (lib/session.ts).
vi.mock('@/lib/ai/private', () => ({ generateText: vi.fn() }))

let db: FakeDb
const sb = () => db as unknown as SupabaseClient
const PHONE = '+48500100200'

beforeEach(() => {
  db = new FakeDb()
  vi.stubEnv('MISK_SUPERADMIN_2FA', '')
})
afterEach(() => {
  vi.unstubAllEnvs()
})

describe('tryb SA na WhatsAppie wymaga 2FA', () => {
  it('konto super_admin bez 2FA nie jest rozpoznane po numerze', async () => {
    db.rows('users').push({ id: 'sa-1', name: 'Admin', role: 'super_admin', phone: PHONE })
    const { findSuperAdminByPhone } = await import('@/lib/whatsapp/superadmin')
    expect(await findSuperAdminByPhone(sb(), PHONE)).toBeNull()
  })

  it('konto super_admin z 2FA – tryb SA działa', async () => {
    db.rows('users').push({
      id: 'sa-1',
      name: 'Admin',
      role: 'super_admin',
      phone: PHONE,
      totp_enabled_at: '2026-12-01T10:00:00Z',
      totp_secret_enc: 'enc',
    })
    const { findSuperAdminByPhone } = await import('@/lib/whatsapp/superadmin')
    expect(await findSuperAdminByPhone(sb(), PHONE)).toEqual({ id: 'sa-1', name: 'Admin' })
  })

  it('zwykłe konto z tym numerem – brak trybu SA', async () => {
    db.rows('users').push({
      id: 'u-1',
      name: 'Jan',
      role: 'client',
      phone: PHONE,
      totp_enabled_at: 'x',
      totp_secret_enc: 'y',
    })
    const { findSuperAdminByPhone } = await import('@/lib/whatsapp/superadmin')
    expect(await findSuperAdminByPhone(sb(), PHONE)).toBeNull()
  })
})
