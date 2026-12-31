import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { store, fakeClient } from './bezpieczenstwo/fakedb'

// wejście superadmina w cudzą firmę i zmiana cudzego konta (e-mail, telefon, 2FA)
// zawsze zostawia wpis w „Dostępach firmy”, a zmiana konta – e-mail do osoby na dotychczasowy adres.
let me: Record<string, unknown> | null = null
vi.mock('@/lib/session', () => ({
  getSessionUser: async () => me,
  getRealSessionUser: async () => me,
  getSession: async () => (me ? { uid: me.id } : null),
  getRequestUser: async () => me,
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))
const sent: { to: string[]; subject: string; text?: string }[] = []
vi.mock('@/lib/email/send', () => ({
  sendEmail: async (m: { to: string[]; subject: string; text?: string }) => {
    sent.push(m)
    return { id: 'mail-1' }
  },
}))

const SA = { id: 'sa', role: 'super_admin', email: 'sa@misk.pl', name: 'Obsługa MiSK' }
const req = (body: unknown) =>
  new NextRequest(new URL('/api/nimda', 'https://x'), { method: 'POST', body: JSON.stringify(body) })
const events = () => (store.company_admin_events ?? []).filter(e => e.action === 'superadmin_access')

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  sent.length = 0
  me = SA
  store.companies = [
    { id: 'A', name: 'Firma A', nip: '1111111111', deleted_at: null },
    { id: 'B', name: 'Firma B', nip: '2222222222', deleted_at: null },
    { id: 'OWN', name: 'Firma superadmina', nip: '3333333333', deleted_at: null },
  ]
  store.users = [
    SA,
    {
      id: 'u1',
      role: 'client',
      email: 'stary@firma-a.pl',
      phone: '+48500100200',
      name: 'Anna Właścicielka',
      totp_enabled_at: '2026-12-01T10:00:00Z',
      totp_secret_enc: 'enc',
    },
  ]
  store.company_users = [
    { id: 'cu1', company_id: 'A', user_id: 'u1', role: 'company_owner', permissions: null },
    { id: 'cu2', company_id: 'B', user_id: 'u1', role: 'viewer', permissions: null },
    { id: 'cu3', company_id: 'OWN', user_id: 'sa', role: 'company_owner', permissions: null },
  ]
})

describe('ślad wejścia superadmina w firmę', () => {
  it('requireCompanyAccess w cudzej firmie zapisuje wpis bez okna z powodem (raz na godzinę)', async () => {
    const { requireCompanyAccess } = await import('@/lib/auth/company-access')
    const g = await requireCompanyAccess('B')
    expect(g.error).toBeUndefined()
    expect(events().filter(e => e.company_id === 'B')).toHaveLength(1)
    expect(events()[0].actor_id).toBe('sa')
    await requireCompanyAccess('B')
    expect(events().filter(e => e.company_id === 'B')).toHaveLength(1)
  })

  it('canAccessCompany w cudzej firmie też zapisuje wpis', async () => {
    const { canAccessCompany } = await import('@/lib/auth/company-access')
    expect(await canAccessCompany(SA, 'A')).toBe(true)
    expect(events().filter(e => e.company_id === 'A')).toHaveLength(1)
  })

  it('własna firma superadmina – bez wpisu', async () => {
    const { requireCompanyAccess } = await import('@/lib/auth/company-access')
    await requireCompanyAccess('OWN')
    expect(events().filter(e => e.company_id === 'OWN')).toHaveLength(0)
  })

  it('Testowa firma superadmina – bez wpisu, a cudza firma demo – z wpisem', async () => {
    const { linkedDemoEmail } = await import('@/lib/demo/linked-email')
    store.companies.push(
      { id: 'DEMO-SA', name: 'Budmar Demo', nip: '0000000001', is_demo: true, deleted_at: null },
      { id: 'DEMO-GOSC', name: 'Budmar Demo', nip: '0000000002', is_demo: true, deleted_at: null },
    )
    store.users.push({ id: 'sa-demo', role: 'company_owner', email: linkedDemoEmail('sa'), is_demo: true })
    store.company_users.push(
      { id: 'cu4', company_id: 'DEMO-SA', user_id: 'sa-demo', role: 'company_owner', permissions: null },
      { id: 'cu5', company_id: 'DEMO-GOSC', user_id: 'u1', role: 'company_owner', permissions: null },
    )
    const { requireCompanyAccess } = await import('@/lib/auth/company-access')
    await requireCompanyAccess('DEMO-SA')
    await requireCompanyAccess('DEMO-GOSC')
    expect(events().map(e => e.company_id)).toEqual(['DEMO-GOSC'])
  })

  it('wpis jest widoczny dla firmy w „Dostępach firmy” z czytelnym opisem', async () => {
    const { supportAccessLabel } = await import('@/lib/support-access')
    expect(supportAccessLabel({ source: 'server', reason: 'unspecified' })).toContain('Wejście do danych firmy')
    expect(
      supportAccessLabel({ source: 'account_change', changes: ['email', '2fa_disabled'], target_name: 'Anna' }),
    ).toBe('Zmiana konta osoby Anna: zmiana adresu e-mail, wyłączenie weryfikacji dwuetapowej (2FA)')
  })
})

describe('potwierdzenie wejścia superadmina do cudzej firmy', () => {
  const confirm = (companyId: string, reason = 'support_request', at = new Date().toISOString()) =>
    (store.company_admin_events ??= []).push({
      id: `e-${companyId}-${reason}`,
      company_id: companyId,
      actor_id: 'sa',
      action: 'superadmin_access',
      details: { source: 'company_switcher', reason },
      created_at: at,
    })

  it('bez potwierdzenia: odczyt działa (z wpisem), zmiana – 403 z prośbą o powód', async () => {
    const { requireCompanyAccess, canAccessCompany } = await import('@/lib/auth/company-access')
    expect((await requireCompanyAccess('A')).error).toBeUndefined()
    const w = await requireCompanyAccess('A', { write: true })
    expect(w.error?.status).toBe(403)
    expect(((await w.error!.json()) as { error: string }).error).toMatch(/potwierdź wejście/)
    expect(await canAccessCompany(SA, 'A', { write: true })).toBe(false)
  })

  it('wpis „bez podania powodu” (zamknięte okno, ślad z serwera) nie wystarcza', async () => {
    confirm('A', 'unspecified')
    const { requireCompanyAccess } = await import('@/lib/auth/company-access')
    expect((await requireCompanyAccess('A', { write: true })).error?.status).toBe(403)
  })

  it('po potwierdzeniu z powodem zmiany działają; własna firma bez potwierdzenia', async () => {
    confirm('B')
    const { requireCompanyAccess } = await import('@/lib/auth/company-access')
    expect((await requireCompanyAccess('B', { write: true })).error).toBeUndefined()
    expect((await requireCompanyAccess('OWN', { write: true })).error).toBeUndefined()
  })
})

describe('zmiana cudzego konta przez superadmina', () => {
  it('update-user z nowym e-mailem: wpis w każdej firmie osoby i e-mail na stary adres', async () => {
    const { POST } = await import('@/app/api/nimda/route')
    const res = await POST(req({ action: 'update-user', userId: 'u1', updates: { email: 'nowy@zly.pl' } }))
    expect(res.status).toBe(200)
    const ev = events()
    expect(ev.map(e => e.company_id).sort()).toEqual(['A', 'B'])
    expect((ev[0].details as { changes: string[] }).changes).toEqual(['email'])
    expect(sent).toHaveLength(1)
    expect(sent[0].to).toEqual(['stary@firma-a.pl'])
  })

  it('update-user ze zmianą telefonu: wpis i powiadomienie', async () => {
    const { POST } = await import('@/app/api/nimda/route')
    await POST(req({ action: 'update-user', userId: 'u1', updates: { phone: '+48600700800' } }))
    expect((events()[0].details as { changes: string[] }).changes).toEqual(['phone'])
    expect(sent).toHaveLength(1)
  })

  it('update-user tylko z imieniem – bez wpisu i bez e-maila', async () => {
    const { POST } = await import('@/app/api/nimda/route')
    await POST(req({ action: 'update-user', userId: 'u1', updates: { name: 'Anna K.' } }))
    expect(events()).toHaveLength(0)
    expect(sent).toHaveLength(0)
  })

  it('disable-2fa: wpis w każdej firmie osoby i e-mail do niej', async () => {
    const { POST } = await import('@/app/api/nimda/route')
    const res = await POST(req({ action: 'disable-2fa', userId: 'u1' }))
    expect((await res.json()).success).toBe(true)
    expect(events()).toHaveLength(2)
    expect((events()[0].details as { changes: string[] }).changes).toEqual(['2fa_disabled'])
    expect(sent[0].to).toEqual(['stary@firma-a.pl'])
  })
})
