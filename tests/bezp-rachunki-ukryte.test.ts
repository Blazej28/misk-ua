import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeClient, store } from './bezpieczenstwo/fakedb'

// Audyt P1-01, P1-02, P7-01: salda rachunków ukrytych przed księgową i rachunek główny na fakturach.
let me: Record<string, unknown> | null = null
vi.mock('@/lib/session', () => ({
  getSessionUser: async () => me,
  getRealSessionUser: async () => me,
  getSession: async () => (me ? { uid: me.id } : null),
  getRequestUser: async () => me,
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))
const sync = vi.hoisted(() => vi.fn())
vi.mock('@/lib/enable-banking/server', () => ({ syncConnection: sync, disconnect: async () => undefined }))

const MAIN = '61109010140000071219812874'
const user = (id: string) => (me = { id, role: 'client', email: `${id}@x.pl`, name: id })
const post = (url: string, body: unknown = {}) =>
  new NextRequest(`https://x${url}`, { method: 'POST', body: JSON.stringify(body) })
const settings = async () => {
  const { GET } = await import('@/app/api/invoicing/settings/route')
  const r = await GET(new NextRequest('https://x/api?company_id=X'))
  expect(r.status).toBe(200)
  return (await r.json()).bank_accounts as Record<string, unknown>[]
}

beforeEach(() => {
  sync.mockReset().mockResolvedValue({ accounts: 1, new: 0, warnings: [], balance: { r1: 120.5 } })
  for (const k of Object.keys(store)) delete store[k]
  // JDG: księgowa domyślnie nie widzi rachunków
  store.companies = [{ id: 'X', name: 'Firma', legal_form: 'jdg', tax_form: 'ryczalt', deleted_at: null }]
  store.company_users = [
    { company_id: 'X', user_id: 'wlasciciel', role: 'company_owner', permissions: null },
    { company_id: 'X', user_id: 'ksiegowa', role: 'accountant', permissions: ['invoices', 'bank', 'bank_balance'] },
    { company_id: 'X', user_id: 'fakturzysta', role: 'invoicer', permissions: ['invoices'] },
  ]
  store.company_bank_accounts = [
    { id: 'r1', company_id: 'X', account_number: MAIN, is_default: true, kind: 'main', opening_balance: 98765.43 },
  ]
  store.bank_connections = [{ id: 'c1', company_id: 'X' }]
})

describe('salda rachunków', () => {
  it('ustawienia faktur: saldo widzi właściciel, a księgowa i fakturzysta tylko numer', async () => {
    user('wlasciciel')
    expect((await settings())[0].opening_balance).toBe(98765.43)
    for (const who of ['ksiegowa', 'fakturzysta']) {
      user(who)
      const [a] = await settings()
      expect(a.account_number, who).toBe(MAIN)
      expect(JSON.stringify(a), who).not.toContain('98765')
    }
  })
})

describe('rachunek główny', () => {
  it('ponowne dodanie z innym rodzajem nie zdejmuje rachunku głównego, gdy robi to osoba z Bankiem', async () => {
    const { POST } = await import('@/app/api/invoicing/bank-accounts/route')
    const go = (extra = {}) => POST(post('/api', { company_id: 'X', account_number: MAIN, ...extra }))
    user('ksiegowa')
    expect((await go({ kind: 'additional' })).status).toBe(403)
    expect(store.company_bank_accounts[0]).toMatchObject({ is_default: true, kind: 'main' })
    // sama nazwa: wolno, ale odpowiedź nie zdradza salda
    const ok = await go({ name: 'Firmowe' })
    expect(ok.status).toBe(200)
    expect(JSON.stringify(await ok.json())).not.toContain('98765')
    user('wlasciciel')
    expect((await go({ kind: 'additional' })).status).toBe(200)
  })
})
