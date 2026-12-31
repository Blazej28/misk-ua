import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))

import { packageCharge } from '@/lib/service-panel/core'
import { officeClientIds, officeCompanyIds } from '@/lib/office-commission/server'
import { chooseCompanyPackage, companyPackageView } from '@/lib/service-panel/packages'

// Decyzja 28.12.2026: biuro nie ma okresu próbnego, rabatu ani wyboru pakietu – wszystko w cenie opłaty 11%.
const owner = (company_id: string, role: string) => ({
  id: `cu-${company_id}`,
  company_id,
  user_id: `u-${company_id}`,
  role: 'company_owner',
  users: { role },
})
const today = new Date().toISOString()

beforeEach(() => {
  db = new ChaosDb()
  db.tables.companies = ['nowe', 'biuro', 'czeka', 'wlasna', 'firma'].map(id => ({
    id,
    name: id,
    created_at: today,
    is_demo: false,
    deleted_at: null,
  }))
  db.tables.company_users = [
    owner('nowe', 'accountant_admin'),
    owner('biuro', 'company_owner'),
    owner('czeka', 'company_owner'),
    owner('wlasna', 'accountant_admin'),
    owner('firma', 'company_owner'),
  ]
  db.tables.office_commission_offices = [
    { company_id: 'biuro', status: 'verified' },
    { company_id: 'czeka', status: 'pending' },
    { company_id: 'wlasna', status: 'own_accountant' },
  ]
  db.tables.misk_company_promotions = [
    { company_id: 'nowe', code: 'start-2027', free_until: null, discount_pct: 50, discount_until: '2027-12-31' },
  ]
  db.tables.misk_packages = [
    { code: 'start', name: 'Start', price_net: 0, yearly_months: 12, sort: 10, active: true },
    { code: 'firma_pro', name: 'Premium', price_net: 649, yearly_months: 12, sort: 40, active: true },
  ]
})

describe('biuro rachunkowe a pakiety', () => {
  it('biuro: świeżo założone, zweryfikowane i do weryfikacji; „Własna księgowa” to klient', async () => {
    const ids = await officeCompanyIds(db as never, ['nowe', 'biuro', 'czeka', 'wlasna', 'firma'])
    expect([...ids].sort()).toEqual(['biuro', 'czeka', 'nowe'])
  })

  it('nowe biuro: pełny pakiet bez terminu próby i bez rabatu 50%, wyboru pakietu nie ma', async () => {
    const v = await companyPackageView('nowe')
    expect(v).toMatchObject({ office: true, promotion: null, current: { code: 'firma_pro', trial_until: null } })
    expect(await chooseCompanyPackage('nowe', { package_code: 'firma_pro' }, 'u-nowe')).toHaveProperty('error')
  })

  it('zwykła firma i firma z własną księgową: 14 dni próby jak dotąd', async () => {
    for (const id of ['firma', 'wlasna']) {
      const v = await companyPackageView(id)
      expect(v.office).toBe(false)
      expect(v.current.trial_until).toBeTruthy()
    }
  })
})

describe('klient biura rachunkowego: 129 zł mniej', () => {
  const member = (user: string, company: string, role: string) => ({
    id: `cu-${user}-${company}`,
    company_id: company,
    user_id: user,
    role,
  })

  it('klient prowadzony przez biuro i firma z polecenia biura; nie własna księgowa, zwykła firma ani samo biuro', async () => {
    db.tables.company_users.push(
      member('u-biuro', 'firma', 'accountant'),
      member('u-wlasna', 'czeka', 'accountant'),
      member('u-biuro', 'nowe', 'accountant'),
      member('u-polecony', 'polecona', 'company_owner'),
      member('u-inny', 'inna', 'company_owner'),
      member('u-wlasna', 'inna', 'accountant'),
    )
    db.tables.referrals = [
      { id: 'r1', referred_company_id: 'polecona', referrer_user_id: 'u-biuro', status: 'active' },
      { id: 'r2', referred_company_id: 'inna', referrer_user_id: 'u-biuro', status: 'blocked' },
    ]
    const ids = await officeClientIds(db as never, ['nowe', 'biuro', 'czeka', 'wlasna', 'firma', 'polecona', 'inna'])
    expect([...ids].sort()).toEqual(['firma', 'polecona'])
    // Zapisana promocja 50% nie działa u klienta biura; okres próbny i firma bez biura bez zmian
    const promo = { code: 'start-2027', free_until: null, discount_pct: 50, discount_until: '2027-12-31' }
    db.tables.misk_company_promotions = ['firma', 'wlasna'].map(company_id => ({ company_id, ...promo }))
    const client = await companyPackageView('firma')
    expect(client).toMatchObject({ office_client_discount: 129, promotion: { discount_pct: 0, discount_until: null } })
    expect(client.promotion?.free_until).toBeTruthy()
    expect(await companyPackageView('wlasna')).toMatchObject({ promotion: { discount_pct: 50 } })
    expect(await companyPackageView('wlasna')).toMatchObject({ office_client_discount: 0 })
  })

  it('kwota: Firma 0 zł, Premium 520 zł; indywidualna i „Własna księgowa” bez zmian', () => {
    const cp = { discount_pct: 0, billing_period: 'month', since: '2026-12-01', price_override: null } as never
    const pkg = (code: string, price_net: number) => ({ code, name: code, price_net, yearly_months: 12 })
    const amount = (p: ReturnType<typeof pkg>, over = {}, promo: unknown = null) =>
      packageCharge('2027-01', p, { ...(cp as object), ...over } as never, promo as never, true).amount
    expect(amount(pkg('start', 0))).toBe(0)
    expect(amount(pkg('firma', 129))).toBe(0)
    expect(amount(pkg('firma_pro', 649))).toBe(520)
    expect(amount(pkg('firma_pro', 649), { price_override: 300 })).toBe(300)
    expect(amount(pkg('wlasna_ksiegowa', 1049))).toBe(1049)
  })
})
